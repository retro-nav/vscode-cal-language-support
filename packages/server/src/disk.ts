import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { decode, detectEncoding, looksLikeCal } from '@cal/core';

/** From this size on, a file is read in parts. */
export const LARGE = 1 << 24;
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
  const file = openSync(path, 'r');
  let later: Iterable<T> | undefined;
  try {
    const { size } = fstatSync(file);
    const read: Reader = (from, to) => {
      const bytes = Buffer.allocUnsafeSlow(to - from);
      let at = 0;
      while (at < bytes.length) {
        const n = readSync(file, bytes, at, bytes.length - at, from + at);
        if (!n) {
          break;
        }
        at += n;
      }
      return bytes.subarray(0, at);
    };
    if (!/\.cal$/i.test(path)) {
      const head = read(0, Math.min(size, HEAD));
      if (!looksLikeCal(decode(head, detectEncoding(head).encoding))) {
        return undefined;
      }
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
  const rest = later;
  return (function* () {
    try {
      yield* rest;
    } finally {
      closeSync(file);
    }
  })();
}
