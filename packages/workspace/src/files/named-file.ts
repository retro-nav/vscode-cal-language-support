import { readdirSync } from 'node:fs';
import { join } from 'node:path';

/** On Windows and Mac a file is found under any spelling, on a Linux build server only under its own. So another one counts nowhere. */
export interface NamedFile {
  path: string;
  isMisspelt: boolean;
}

/** The file with this name, which is in small letters, or one that differs only in its case, or in `.yml` for `.yaml`. Throws when the folder cannot be read. */
export function fileNamed(folder: string, name: string): NamedFile | undefined {
  const names = readdirSync(folder).filter((candidate) => candidate.toLowerCase().replace(/\.yml$/, '.yaml') === name);
  if (names.includes(name)) {
    return { path: join(folder, name), isMisspelt: false };
  }
  return names.length ? { path: join(folder, names[0]), isMisspelt: true } : undefined;
}
