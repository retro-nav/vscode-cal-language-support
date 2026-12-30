// Reads files for the index, in a thread of its own: a key in the editor never waits for it (Q-PER-4).
import { statSync } from 'node:fs';
import { Names, type ObjectDeclaration, type Section, fileDeclarations, largeFileDeclarations } from '@cal/core';
import { LARGE_FILE_BYTES, withFile } from '../files/disk.ts';
import { Portion } from './portion.ts';
import { portToParent } from '../threads.ts';

export interface FileToRead {
  path: string;
  /** Which wish for this file it is; it comes back with the answer. */
  seq: number;
  /** Only the objects that begin here: a large file is shared by several threads. */
  section?: Section & { index: number; of: number };
}
export interface Job {
  encoding?: string;
  files: FileToRead[];
}
/** A part of what a file declares. */
export interface Part {
  path: string;
  seq: number;
  objects: ObjectDeclaration[];
  /** Is there with the last part of the file. */
  state?: 'read' | 'other' | 'gone' | 'failed';
  /** Size and time of the file, as they were before it was read. */
  stamp?: Stamp;
  section?: { index: number; of: number; lines: number };
}
export interface Stamp {
  size: number;
  time: number;
}
/** `done` stands with the last answer to a job. */
export interface Answer {
  parts: Part[];
  done: boolean;
}

/** Portions on their way. More would pile up at the other side; with one, this thread would wait for every answer. */
const MAX_UNDERWAY = 4;

const port = portToParent();
const names = new Names();

/** Sends parts in portions, and waits while too many of them are on their way. */
class Outbox {
  private readonly portion = new Portion<Part>();
  private underway = 0;
  private wake = () => {};

  /** Adds an object to a part that is still being filled. True when the part must be sent now. */
  collect(part: Part, object: ObjectDeclaration): boolean {
    part.objects.push(object);
    this.portion.weigh(object);
    return this.portion.isFull;
  }
  async sendUnfinished(part: Part) {
    this.portion.add(part);
    await this.send();
  }
  async finish(part: Part) {
    this.portion.add(part);
    this.portion.weighFile();
    if (this.portion.isFull) {
      await this.send();
    }
  }
  async send(done = false) {
    port.postMessage({ parts: this.portion.take(), done } satisfies Answer);
    this.underway++;
    if (this.underway >= MAX_UNDERWAY) {
      await new Promise<void>((resolve) => {
        this.wake = resolve;
      });
    }
  }
  arrived() {
    this.underway--;
    this.wake();
  }
}
const outbox = new Outbox();

const declarationsIn = (path: string, encoding: string | undefined, section?: Section) =>
  withFile(path, (size, read) =>
    size < LARGE_FILE_BYTES && !section
      ? { now: fileDeclarations(read(0, size), encoding, names) }
      : { later: largeFileDeclarations({ size, read, configured: encoding }, names, { section }) },
  );

async function readFile({ path, seq, section }: FileToRead, encoding: string | undefined) {
  const newPart = (): Part => ({
    path,
    seq,
    objects: [],
    section: section && { index: section.index, of: section.of, lines: section.lines ?? 0 },
  });
  let part = newPart();
  try {
    const { size, mtimeMs } = statSync(path);
    const objects = declarationsIn(path, encoding, section);
    for (const object of objects ?? []) {
      if (outbox.collect(part, object)) {
        await outbox.sendUnfinished(part);
        part = newPart();
      }
    }
    if (part.section) {
      part.section.lines = section?.lines ?? 0; // known only when the section was read to its end
    }
    part.state = objects ? 'read' : 'other';
    part.stamp = { size, time: mtimeMs };
  } catch (error) {
    part.state = (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'gone' : 'failed';
  }
  await outbox.finish(part);
}

async function read({ files, encoding }: Job) {
  for (const file of files) {
    await readFile(file, encoding);
  }
  await outbox.send(true);
}

/** One job after another: the next one waits here, so that there is always something to do. */
let work = Promise.resolve();
/** A job, or `null` for each answer that has arrived. */
port.on('message', (job: Job | null) => {
  if (job) {
    work = work.then(() => read(job));
  } else {
    outbox.arrived();
  }
});
