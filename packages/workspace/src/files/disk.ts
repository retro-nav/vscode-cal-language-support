import { closeSync, fstatSync, openSync, readSync, statSync } from 'node:fs';
import { decode, detectEncoding, hasLaterObject, looksLikeCal } from '@cal/core';

/** From this size on, a file is read in parts. */
export const LARGE_FILE_BYTES = 1 << 24;
/** So many bytes at the beginning say whether a file is C/AL. */
const HEAD = 4096;
type Reader = (from: number, to: number) => Uint8Array;

/**
 * What `use` makes of a file. Nothing when the file is not C/AL: `.cal` always is, for others the beginning decides (FMT-002).
 * The file stays open while `later` is being read.
 */
export function withFile<T>(
  path: string,
  use: (size: number, read: Reader) => { now: Iterable<T> } | { later: Iterable<T> },
): Iterable<T> | undefined {
  const { file, size } = openFile(path);
  let later: Iterable<T> | undefined;
  try {
    const read: Reader = (from, to) => readBytes(file, from, to);
    if (!/\.cal$/i.test(path) && !beginsLikeCal(read(0, Math.min(size, HEAD)))) {
      return undefined;
    }
    const made = use(size, read);
    if ('now' in made) {
      return made.now;
    }
    later = made.later;
  } finally {
    if (!later) {
      closeSync(file);
    }
  }
  return closingAfter(file, later);
}

/** False also for what nobody can look at. */
export function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** Whether a file begins like C/AL now. False also for what cannot be read. */
export function isCalNow(path: string): boolean {
  try {
    return withFile(path, () => ({ now: [] })) !== undefined;
  } catch {
    return false;
  }
}

/** So far a header is looked for in a file that does not begin with one. */
const SEARCHED = 1 << 16;

/** Whether a file that is no C/AL was meant to be some. */
export function hasObjectBelow(path: string): boolean {
  const { file, size } = openFile(path);
  try {
    const head = readBytes(file, 0, Math.min(size, SEARCHED));
    return hasLaterObject(decode(head, detectEncoding(head).encoding));
  } finally {
    closeSync(file);
  }
}

/** Windows opens a folder too, and says that it has 0 bytes: it would count as an empty file. */
function openFile(path: string): { file: number; size: number } {
  const file = openSync(path, 'r');
  try {
    const stats = fstatSync(file);
    if (!stats.isFile()) {
      throw new Error('it is not a file');
    }
    return { file, size: stats.size };
  } catch (error) {
    closeSync(file);
    throw error;
  }
}

/** Fewer bytes than asked for when the file ends before. */
function readBytes(file: number, from: number, to: number): Uint8Array {
  const bytes = Buffer.allocUnsafeSlow(to - from);
  let length = 0;
  while (length < bytes.length) {
    const count = readSync(file, bytes, length, bytes.length - length, from + length);
    if (!count) {
      break;
    }
    length += count;
  }
  return bytes.subarray(0, length);
}

const beginsLikeCal = (head: Uint8Array) => looksLikeCal(decode(head, detectEncoding(head).encoding));

function* closingAfter<T>(file: number, items: Iterable<T>): Generator<T> {
  try {
    yield* items;
  } finally {
    closeSync(file);
  }
}
