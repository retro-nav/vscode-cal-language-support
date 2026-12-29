import type { Worker } from 'node:worker_threads';
import type { ObjectDeclaration, Section, Workspace } from '@cal/core';
import { LARGE_FILE_BYTES } from '../workspace/disk.ts';
import type { Index } from '../workspace/index.ts';
import type { FromSeeker, Key, Seek, ToSeeker, Uses } from './seeker.ts';
import { sectionsOf, startThread, threadCount } from '../workspace/threads.ts';

/** So many files are one job for a thread. */
const BATCH = 40;
/** More sections than threads, so that a slow one holds up less. */
const SECTIONS_PER_THREAD = 2;
/** How often a thread that is busy is asked whether somebody still waits for it, in milliseconds. */
const STOP_CHECK = 100;

export interface Search extends Pick<Seek, 'identity' | 'counts' | 'words' | 'number' | 'rows'> {
  /** The text of open documents, as it is at the beginning. */
  open: Map<string, string>;
  /** Only these files, and not the whole workspace. */
  only?: ReadonlySet<string>;
}
/** What a search asks the index. */
export type SearchedIndex = Pick<Index, 'paths' | 'size' | 'codePage'> & Pick<Workspace, 'object' | 'named'>;
export interface SearchControl {
  /** The search ends early when this says so. */
  stopped(): boolean;
  progress(done: number, all: number): void;
}
/** How often each identity is used, by file. */
export type CountsByFile = Map<string, Map<string, number>>;
export interface SearchResult {
  uses: Uses[];
  /** Only of what the search was to count. */
  counts: CountsByFile;
  /** So many files could not be read. */
  failed: number;
}
type SeekerResult = Exclude<FromSeeker, { need: Key[] }>;

interface FilesTask {
  is: 'files';
  files: string[];
}
/** Several threads share a large file. Nobody knows on which line a section begins before those above it are read. */
interface SectionTask {
  is: 'section';
  file: string;
  section: Section;
  result?: SeekerResult;
}
type Task = FilesTask | SectionTask;
const filesOf = (task: Task) => (task.is === 'files' ? task.files : [task.file]);

/** Uses of one thing in all files of the workspace (RES-020). */
export function findUsesInFiles(
  index: SearchedIndex,
  program: string,
  search: Search,
  control: SearchControl,
): Promise<SearchResult> {
  return new UseSearch(index, program, search, control).run();
}

class UseSearch {
  private readonly index: SearchedIndex;
  private readonly program: string;
  private readonly search: Search;
  private readonly control: SearchControl;
  private readonly tasks: Task[];
  private readonly fileCount: number;
  private readonly uses: Uses[] = [];
  private readonly counts: CountsByFile = new Map();
  /** A large file is one file, however many of its sections were lost. */
  private readonly lostLargeFiles = new Set<string>();
  private lostFiles = 0;
  private nextTask = 0;
  private finishedFiles = 0;

  constructor(index: SearchedIndex, program: string, search: Search, control: SearchControl) {
    this.index = index;
    this.program = program;
    this.search = search;
    this.control = control;
    this.tasks = this.plan();
    this.fileCount = this.tasks.reduce((count, task) => count + filesOf(task).length, 0);
  }

  async run(): Promise<SearchResult> {
    const threads = Math.min(threadCount(), this.tasks.length);
    await Promise.all(
      Array.from({ length: threads }, () => new Promise<void>((resolve) => new SeekerThread(this, resolve))),
    );
    if (!this.isStopped) {
      this.loseTasksWithoutThread();
    }
    for (const found of this.usesInLargeFiles()) {
      this.uses.push(found);
    }
    return { uses: this.uses, counts: this.counts, failed: this.lostFiles + this.lostLargeFiles.size };
  }

  // ---- for its threads

  get isStopped() {
    return this.control.stopped();
  }
  startThread(): Worker {
    return startThread(this.program);
  }
  takeTask(): Task | undefined {
    return this.isStopped ? undefined : this.tasks[this.nextTask++];
  }
  seekOf(task: Task): Seek {
    const { open, only: _, ...wanted } = this.search;
    const files = filesOf(task);
    const texts: Record<string, string> = {};
    for (const file of files) {
      const text = open.get(file);
      if (text !== undefined) {
        texts[file] = text;
      }
    }
    const section = task.is === 'section' ? task.section : undefined;
    return { files, section, texts, encoding: this.index.codePage, ...wanted };
  }
  /** `Table 18` is a number, `Table:18` a name. */
  objectOf(key: Key): ObjectDeclaration | null {
    const at = key.search(/[ :]/);
    const type = key.slice(0, at);
    const name = key.slice(at + 1);
    const isNumber = key[at] === ' ' && /^\d+$/.test(name);
    return (isNumber ? this.index.object(type, Number(name)) : this.index.named(type, name)) ?? null;
  }
  private addCounts({ file, counts = {} }: Uses) {
    for (const [identity, count] of Object.entries(counts)) {
      const byFile = this.counts.get(identity) ?? new Map<string, number>();
      byFile.set(file, (byFile.get(file) ?? 0) + count);
      this.counts.set(identity, byFile);
    }
  }
  finish(task: Task, result: SeekerResult) {
    for (const found of result.uses ?? []) {
      this.addCounts(found);
    }
    if (task.is === 'section') {
      task.result = result;
    } else {
      for (const found of result.uses ?? []) {
        this.uses.push(found);
      }
    }
    if (result.failed) {
      this.lose(task, result.failed);
    }
    this.finishedFiles += filesOf(task).length;
    this.control.progress(this.finishedFiles, this.fileCount);
  }
  lose(task: Task, files = filesOf(task).length) {
    if (task.is === 'section') {
      this.lostLargeFiles.add(task.file);
    } else {
      this.lostFiles += files;
    }
  }

  // ---- before and after

  private plan(): Task[] {
    const { open, only } = this.search;
    const isLeftOut = (file: string) => only !== undefined && !only.has(file);
    const tasks: Task[] = [];
    const small = [...open.keys()].filter((file) => !isLeftOut(file));
    for (const file of this.index.paths()) {
      if (open.has(file) || isLeftOut(file)) {
        continue;
      }
      const size = this.index.size(file);
      if (size < LARGE_FILE_BYTES) {
        small.push(file);
        continue;
      }
      for (const section of sectionsOf(size, threadCount() * SECTIONS_PER_THREAD)) {
        tasks.push({ is: 'section', file, section });
      }
    }
    for (let i = 0; i < small.length; i += BATCH) {
      tasks.push({ is: 'files', files: small.slice(i, i + BATCH) });
    }
    return tasks;
  }
  private loseTasksWithoutThread() {
    for (const task of this.tasks.slice(this.nextTask)) {
      this.lose(task);
    }
  }
  private usesInLargeFiles(): Uses[] {
    const sections = this.tasks.filter((task) => task.is === 'section');
    return [...Map.groupBy(sections, ({ file }) => file)]
      .map(([file, tasks]) => ({
        file,
        places: placesInSections(tasks),
        isDamaged: tasks.some(({ result }) => result?.uses?.some(({ isDamaged }) => isDamaged)),
      }))
      .filter(({ places, isDamaged }) => places.length || isDamaged);
  }
}

/** Each section has counted its lines from its own beginning. */
function placesInSections(tasks: SectionTask[]): Uses['places'] {
  const places: Uses['places'] = [];
  let firstLine = 0;
  for (const { result } of tasks) {
    if (result?.lines === undefined) {
      break; // stopped or lost: the lines of what follows are unknown
    }
    for (const found of result.uses ?? []) {
      for (const [line, ...rest] of found.places) {
        places.push([firstLine + line, ...rest]);
      }
    }
    firstLine += result.lines;
  }
  return places;
}

/** Works on one task after another until none is left, the search is stopped, or a file ends the thread. */
class SeekerThread {
  private readonly search: UseSearch;
  private readonly ended: () => void;
  private readonly thread: Worker;
  private readonly watch: NodeJS.Timeout;
  private task: Task | undefined;
  private isOver = false;

  constructor(search: UseSearch, ended: () => void) {
    this.search = search;
    this.ended = ended;
    this.thread = search.startThread();
    this.watch = setInterval(() => {
      if (search.isStopped) {
        this.end();
      }
    }, STOP_CHECK);
    this.thread.on('message', (message: FromSeeker) => this.received(message));
    this.thread.on('error', () => this.lost());
    this.thread.on('exit', () => this.lost());
    this.giveNext();
  }

  private giveNext() {
    this.task = this.search.takeTask();
    if (this.task) {
      this.send({ seek: this.search.seekOf(this.task) });
    } else {
      this.end();
    }
  }
  private received(message: FromSeeker) {
    if ('need' in message) {
      this.send({ known: message.need.map((key) => [key, this.search.objectOf(key)]) });
      return;
    }
    if (this.task) {
      this.search.finish(this.task, message);
    }
    this.giveNext();
  }
  private send(message: ToSeeker) {
    this.thread.postMessage(message);
  }
  private end() {
    if (this.isOver) {
      return;
    }
    this.isOver = true;
    clearInterval(this.watch);
    void this.thread.terminate();
    this.ended();
  }
  /** A file that ends the thread is a file that could not be read; the others go on. */
  private lost() {
    if (this.isOver) {
      return;
    }
    if (this.task) {
      this.search.lose(this.task);
    }
    this.end();
  }
}
