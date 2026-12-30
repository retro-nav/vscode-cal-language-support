import type { Worker } from 'node:worker_threads';
import type { Workspace } from '@cal/core';
import type { Index } from '../index/workspace-index.ts';
import { startThread, threadCount } from '../threads.ts';
import { type FileTask, type WantedFiles, fileTasks } from './file-tasks.ts';
import type { Key, KnownObject } from './remote-workspace.ts';
import type { FileJob, FromThread, JobResult, ToThread } from './thread-jobs.ts';

/** How often a thread that is busy is asked whether somebody still waits for it, in milliseconds. */
const STOP_CHECK = 100;
// shortcut: with more files than this that end their thread, the rest is not read; raise it when a real project has so many
const MOST_LOST_THREADS = 20;

export interface WorkControl {
  /** The work ends early when this says so. */
  stopped(): boolean;
  progress(done: number, all: number): void;
}
export interface FileWork<Job> {
  /** The program of the threads; it calls `serveJobs`. */
  program: string;
  files: Pick<Index, 'paths' | 'size' | 'codePage'>;
  /** Answers what the threads ask about other objects. */
  objects: Workspace;
  wanted: WantedFiles;
  /** What every job says beside its files. */
  order: Omit<Job, keyof FileJob>;
  control: WorkControl;
}
export interface WorkDone<Found> {
  /** With the line on which the text begins from which the thread has counted. */
  found: { item: Found; firstLine: number }[];
  /** Files that could not be read or worked on, and why. */
  failed: Map<string, string>;
}

/** Lets several threads work on files of the workspace. */
export function workOnFiles<Job extends FileJob, Found>(work: FileWork<Job>): Promise<WorkDone<Found>> {
  return new WorkInThreads<Job, Found>(work).run();
}

class WorkInThreads<Job extends FileJob, Found> {
  private readonly work: FileWork<Job>;
  private readonly tasks: FileTask[];
  private readonly fileCount: number;
  private readonly found: WorkDone<Found>['found'] = [];
  private readonly sections = new Map<FileTask, JobResult<Found>>();
  private readonly failed = new Map<string, string>();
  private nextTask = 0;
  private lostThreads = 0;
  private lastReason = '';
  private finishedFiles = 0;

  constructor(work: FileWork<Job>) {
    this.work = work;
    this.tasks = fileTasks(work.files, work.wanted);
    this.fileCount = this.tasks.reduce((count, { files }) => count + files.length, 0);
  }

  async run(): Promise<WorkDone<Found>> {
    const threads = Math.min(threadCount(), this.tasks.length);
    await Promise.all(Array.from({ length: threads }, () => this.keepThread()));
    if (!this.isStopped) {
      for (const task of this.tasks.slice(this.nextTask)) {
        this.fail(task, `not read, because too many threads have ended: ${this.lastReason}`);
      }
    }
    return { found: [...this.found, ...this.foundInSections()], failed: this.failed };
  }

  /** One thread after another, because a file can end the one that reads it. */
  private async keepThread() {
    do {
      await new Promise<void>((resolve) => new WorkingThread(this, resolve));
    } while (!this.isStopped && this.nextTask < this.tasks.length && this.lostThreads < MOST_LOST_THREADS);
  }
  private fail({ files }: FileTask, reason: string) {
    for (const file of files) {
      this.failed.set(file, reason);
    }
  }

  // ---- for its threads

  get isStopped() {
    return this.work.control.stopped();
  }
  startThread(): Worker {
    return startThread(this.work.program);
  }
  takeTask(): FileTask | undefined {
    return this.isStopped || this.nextTask === this.tasks.length ? undefined : this.tasks[this.nextTask++];
  }
  jobOf({ files, section }: FileTask): Omit<Job, keyof FileJob> & FileJob {
    const { wanted, order } = this.work;
    const texts: Record<string, string> = {};
    for (const file of files) {
      const text = wanted.open.get(file);
      if (text !== undefined) {
        texts[file] = text;
      }
    }
    return { ...order, files, section, texts, encoding: this.work.files.codePage };
  }
  /** `Table 18` is a number, `Table:18` a name. */
  objectOf(key: Key): KnownObject {
    const { objects } = this.work;
    const at = key.search(/[ :]/);
    const type = key.slice(0, at);
    const name = key.slice(at + 1);
    const isNumber = key[at] === ' ' && /^\d+$/.test(name);
    const object = isNumber ? objects.object(type, Number(name)) : objects.named(type, name);
    return { key, object: object ?? null, isDoubled: object && objects.isDoubled?.(object) };
  }
  finish(task: FileTask, result: JobResult<Found>) {
    if (task.section) {
      this.sections.set(task, result);
    } else {
      for (const item of result.found) {
        this.found.push({ item, firstLine: 0 });
      }
    }
    for (const { file, reason } of result.failed) {
      this.failed.set(file, reason);
    }
    this.finishedFiles += task.files.length;
    this.work.control.progress(this.finishedFiles, this.fileCount);
  }
  /** Nobody knows which file of the task has ended the thread, so each is tried again alone. */
  lose(task: FileTask, reason: string) {
    this.lostThreads++;
    this.lastReason = reason;
    if (task.files.length > 1) {
      this.tasks.push(...task.files.map((file) => ({ files: [file] })));
    } else {
      this.fail(task, reason);
    }
  }

  /** Nobody knows on which line a section begins before those above it are read. */
  private *foundInSections(): Generator<WorkDone<Found>['found'][number]> {
    const sections = this.tasks.filter(({ section }) => section);
    for (const tasks of Map.groupBy(sections, ({ files }) => files[0]).values()) {
      let firstLine = 0;
      for (const task of tasks) {
        const result = this.sections.get(task);
        if (result?.lines === undefined) {
          break; // stopped or lost: the lines of what follows are unknown
        }
        for (const item of result.found) {
          yield { item, firstLine };
        }
        firstLine += result.lines;
      }
    }
  }
}

/** Works on one task after another until none is left, the work is stopped, or a file ends the thread. */
class WorkingThread<Job extends FileJob, Found> {
  private readonly work: WorkInThreads<Job, Found>;
  private readonly ended: () => void;
  private readonly thread: Worker;
  private readonly watch: NodeJS.Timeout;
  private task: FileTask | undefined;
  private isOver = false;

  constructor(work: WorkInThreads<Job, Found>, ended: () => void) {
    this.work = work;
    this.ended = ended;
    this.thread = work.startThread();
    this.watch = setInterval(() => {
      if (work.isStopped) {
        this.end();
      }
    }, STOP_CHECK);
    this.thread.on('message', (message: FromThread<Found>) => this.received(message));
    this.thread.on('error', (error) => this.lost(String(error)));
    this.thread.on('exit', () => this.lost('the thread that read it has ended'));
    this.giveNext();
  }

  private giveNext() {
    this.task = this.work.takeTask();
    if (this.task) {
      this.send({ job: this.work.jobOf(this.task) });
    } else {
      this.end();
    }
  }
  private received(message: FromThread<Found>) {
    if ('need' in message) {
      this.send({ known: message.need.map((key) => this.work.objectOf(key)) });
      return;
    }
    if (this.task) {
      this.work.finish(this.task, message);
    }
    this.giveNext();
  }
  private send(message: ToThread<Omit<Job, keyof FileJob> & FileJob>) {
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
  private lost(reason: string) {
    if (this.isOver) {
      return;
    }
    if (this.task) {
      this.work.lose(this.task, reason);
    }
    this.end();
  }
}
