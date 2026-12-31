import type { Section } from '@cal/core';
import { LARGE_FILE_BYTES } from '../files/disk.ts';
import { sectionsOf, threadCount } from '../threads/threads.ts';

/** So many files are one job for a thread. */
const BATCH = 40;
/** More sections than threads, so that a slow one holds up less. */
const SECTIONS_PER_THREAD = 2;

/** Several threads share a large file, a section each. */
export interface FileTask {
  files: string[];
  section?: Section;
}
export interface WantedFiles {
  /** The text of open documents, as it is at the beginning. */
  open: ReadonlyMap<string, string>;
  /** Only these files, and not the whole workspace. */
  only?: ReadonlySet<string>;
}

/** Files that are listed already, as the index has them. */
export interface FilesToWorkOn {
  paths(): string[];
  size(file: string): number;
  /** Undefined: found out for each file. */
  readonly codePage: string | undefined;
}

/** The sections of a file stand in their order. */
export function fileTasks(index: Pick<FilesToWorkOn, 'paths' | 'size'>, { open, only }: WantedFiles): FileTask[] {
  const isLeftOut = (file: string) => only !== undefined && !only.has(file);
  const tasks: FileTask[] = [];
  const small = [...open.keys()].filter((file) => !isLeftOut(file));
  for (const file of index.paths()) {
    if (open.has(file) || isLeftOut(file)) {
      continue;
    }
    const size = index.size(file);
    if (size < LARGE_FILE_BYTES) {
      small.push(file);
      continue;
    }
    for (const section of sectionsOf(size, threadCount() * SECTIONS_PER_THREAD)) {
      tasks.push({ files: [file], section });
    }
  }
  for (let i = 0; i < small.length; i += BATCH) {
    tasks.push({ files: small.slice(i, i + BATCH) });
  }
  return tasks;
}
