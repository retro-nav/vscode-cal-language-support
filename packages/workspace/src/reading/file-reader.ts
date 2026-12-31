import type { Worker } from 'node:worker_threads';
import { type ObjectDeclaration, moveDown } from '@cal/core';
import { LARGE_FILE_BYTES } from '../files/disk.ts';
import { sectionsOf, startThread, threadCount } from '../threads/threads.ts';
import type { Stamp } from '../files/stamps.ts';
import type { Answer, FileToRead, Job, Part, ToReader } from './worker.ts';

/** So many files are one job for a thread. */
const BATCH = 40;

export interface ReadFile {
  path: string;
  /** `other` is no C/AL; `failed` could not be read. */
  state: NonNullable<Part['state']>;
  objects: ObjectDeclaration[];
  stamp?: Stamp;
}
export interface ReaderEvents {
  fileRead(file: ReadFile): void;
  /** A part of a job has come in. */
  progressed(): void;
  /** A job is over; perhaps nothing is left to do. */
  jobEnded(): void;
}
/** A file of which some parts have come in. */
interface Unfinished {
  objects: ObjectDeclaration[];
  /** What each thread has found, when several share the file. */
  sections: { objects: ObjectDeclaration[]; lines: number }[];
  finishedSections: number;
}

/** Reads files in threads, the newest wish first. */
export class FileReader {
  encoding: string | undefined;
  private readonly program: string;
  private readonly events: ReaderEvents;
  /** The newest wish for each file; an older answer is dropped. */
  private readonly wanted = new Map<string, number>();
  private lastWish = 0;
  private readonly unfinished = new Map<string, Unfinished>();
  /** The files that no thread has yet; the next one is at the end. */
  private queue: string[] = [];
  private readonly queued = new Set<string>();
  /** The sizes of files that several threads read together, and the sections that no thread has yet. */
  private readonly largeSizes = new Map<string, number>();
  private sections: FileToRead[] = [];
  /** Files of a batch that ended a thread: each is read again on its own. */
  private readonly suspects = new Set<string>();
  /** What each thread was given and has not finished, in order. */
  private readonly threads = new Map<Worker, Job[]>();
  private isStartPlanned = false;

  constructor(program: string, events: ReaderEvents) {
    this.program = program;
    this.events = events;
  }

  /** How many files are still to be read. */
  get waiting() {
    return this.wanted.size;
  }
  wantedFiles() {
    return this.wanted.keys();
  }
  isWanted(file: string) {
    return this.wanted.has(file);
  }
  want(file: string, size = 0) {
    if (size >= LARGE_FILE_BYTES) {
      this.largeSizes.set(file, size);
    } else {
      this.largeSizes.delete(file);
    }
    this.sections = this.sections.filter(({ path }) => path !== file);
    this.wanted.set(file, ++this.lastWish);
    this.unfinished.delete(file);
    if (!this.queued.has(file)) {
      this.queued.add(file);
      this.queue.push(file);
    }
    this.planStart();
  }
  forget(file: string) {
    this.wanted.delete(file);
    this.unfinished.delete(file);
    this.largeSizes.delete(file);
  }
  /** Gives up everything that is still to be read. */
  stop() {
    this.queue = [];
    this.sections = [];
    this.largeSizes.clear();
    this.queued.clear();
    this.suspects.clear();
    this.wanted.clear();
    this.unfinished.clear();
    for (const thread of this.threads.keys()) {
      void thread.terminate();
    }
    this.threads.clear();
  }

  // ---- jobs

  /** Soon, so that many files found together make full batches. */
  private planStart() {
    if (this.isStartPlanned) {
      return;
    }
    this.isStartPlanned = true;
    setImmediate(() => {
      this.isStartPlanned = false;
      while (this.threads.size < threadCount() && (this.queue.length || this.sections.length)) {
        this.startThread();
      }
    });
  }
  private nextJob(): Job | undefined {
    const section = this.sections.shift();
    if (section) {
      return { files: [section], encoding: this.encoding };
    }
    const files: FileToRead[] = [];
    while (files.length < BATCH && this.queue.length) {
      const path = this.queue[this.queue.length - 1];
      const isSuspect = this.suspects.has(path);
      const size = this.largeSizes.get(path);
      const needsOwnJob = isSuspect || size !== undefined;
      if (needsOwnJob && files.length) {
        break;
      }
      this.queue.pop();
      this.queued.delete(path);
      const seq = this.wanted.get(path);
      if (seq === undefined) {
        continue;
      }
      if (size !== undefined && !isSuspect) {
        this.sections = shared({ path, seq }, size);
        return this.nextJob();
      }
      files.push({ path, seq });
      if (needsOwnJob) {
        break;
      }
    }
    return files.length ? { files, encoding: this.encoding } : undefined;
  }

  // ---- threads

  private startThread() {
    const first = this.nextJob();
    if (!first) {
      return;
    }
    const thread = startThread(this.program);
    this.threads.set(thread, []);
    thread.on('message', (answer: Answer) => this.received(thread, answer));
    thread.on('error', () => this.lost(thread));
    thread.on('exit', () => this.lost(thread));
    this.give(thread, first);
    if (!first.files[0].section) {
      this.give(thread, this.nextJob()); // but the sections of one file are for all threads
    }
  }
  private give(thread: Worker, job: Job | undefined) {
    if (job) {
      this.threads.get(thread)?.push(job);
      thread.postMessage({ job } satisfies ToReader);
    }
  }
  private received(thread: Worker, { parts, done }: Answer) {
    const jobs = this.threads.get(thread);
    if (!jobs) {
      return;
    }
    for (const part of parts) {
      this.take(part);
    }
    thread.postMessage({ arrived: true } satisfies ToReader);
    if (!done) {
      this.events.progressed();
      return;
    }
    jobs.shift();
    this.give(thread, this.nextJob());
    if (!jobs.length) {
      this.threads.delete(thread);
      void thread.terminate();
    }
    this.events.jobEnded();
  }
  /** A thread that ended without an answer was ended by a file of its first job. */
  private lost(thread: Worker) {
    const jobs = this.threads.get(thread);
    if (!jobs) {
      return;
    }
    this.threads.delete(thread);
    const [first, ...others] = jobs;
    if (first) {
      this.readApart(first);
    }
    for (const { files } of others) {
      for (const { path } of files.filter((file) => this.isNewest(file))) {
        this.wantAgain(path);
      }
    }
    this.planStart();
    this.events.jobEnded();
  }
  /** Each file is read again on its own, and one that was alone already is given up. */
  private readApart({ files }: Job) {
    for (const { path, seq } of files.filter((file) => this.isNewest(file))) {
      if (files.length === 1) {
        this.take({ path, seq, objects: [], state: 'failed' });
      } else {
        this.suspects.add(path);
        this.wantAgain(path);
      }
    }
  }
  private wantAgain(path: string) {
    this.want(path, this.largeSizes.get(path));
  }
  private isNewest({ path, seq }: { path: string; seq: number }) {
    return this.wanted.get(path) === seq;
  }

  // ---- answers

  private take(part: Part) {
    if (!this.isNewest(part)) {
      return;
    }
    const { path, state, stamp } = part;
    const file = this.collect(part);
    if (!state || (state === 'read' && !isComplete(file, part))) {
      return;
    }
    this.forget(path);
    this.suspects.delete(path);
    this.events.fileRead({ path, state, stamp, objects: file.objects });
  }
  private collect({ path, objects, section }: Part): Unfinished {
    let file = this.unfinished.get(path);
    if (!file) {
      file = { objects: [], sections: [], finishedSections: 0 };
      this.unfinished.set(path, file);
    }
    let target: { objects: ObjectDeclaration[] } = file;
    if (section) {
      file.sections[section.index] ??= { objects: [], lines: 0 };
      target = file.sections[section.index];
    }
    for (const object of objects) {
      target.objects.push(object);
    }
    return file;
  }
}

/** So many threads share a large file. */
function shared({ path, seq }: FileToRead, size: number): FileToRead[] {
  const count = threadCount();
  return sectionsOf(size, count).map((section) => ({ path, seq, section: { ...section, of: count } }));
}

/** Notes the end of a section, and joins the sections when it was the last one. */
function isComplete(file: Unfinished, { section }: Part): boolean {
  if (!section) {
    return true;
  }
  file.sections[section.index].lines = section.lines;
  file.finishedSections++;
  if (file.finishedSections < section.of) {
    return false;
  }
  joinSections(file);
  return true;
}

/** Each section has counted its lines from its own beginning. */
function joinSections(file: Unfinished) {
  let firstLine = 0;
  for (const { objects, lines } of file.sections) {
    moveDown(objects, firstLine);
    firstLine += lines;
    for (const object of objects) {
      file.objects.push(object);
    }
  }
}
