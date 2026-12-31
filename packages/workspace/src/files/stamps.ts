import { type Stats, promises as fs, statSync } from 'node:fs';

/** By these a file is known to be as it was. */
export interface Stamp {
  size: number;
  time: number;
}

/** So many files are asked at once. */
const BATCH = 200;

export const isSameStamp = (stamp: Stamp | undefined, stats: Stats | undefined): boolean =>
  stamp !== undefined && stats !== undefined && stamp.size === stats.size && stamp.time === stats.mtimeMs;

/** Throws when nobody can look at the file. */
export function stampAt(path: string): Stamp {
  const { size, mtimeMs } = statSync(path);
  return { size, time: mtimeMs };
}

/** What the disk says about many files, in batches; nothing about those that nobody can look at. */
export async function* statsOf(files: readonly string[]): AsyncGenerator<[file: string, stats: Stats | undefined][]> {
  for (let i = 0; i < files.length; i += BATCH) {
    const batch = files.slice(i, i + BATCH);
    yield await Promise.all(
      batch.map(
        async (file): Promise<[string, Stats | undefined]> => [file, await fs.stat(file).catch(() => undefined)],
      ),
    );
  }
}

/** The file or folder is not there any more, which is no failure. */
export const isGone = (error: unknown): boolean => (error as NodeJS.ErrnoException).code === 'ENOENT';
