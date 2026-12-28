// The real files that several tests read.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { decode, detectEncoding } from '../src/index.ts';

export function readSource(path: string): string {
  const bytes = new Uint8Array(readFileSync(path));
  return decode(bytes, detectEncoding(bytes).encoding);
}
/** All text files below a folder; none when it does not exist. */
export function listSources(folder: string): string[] {
  if (!existsSync(folder)) {
    return [];
  }
  return readdirSync(folder, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.txt$/i.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
}
