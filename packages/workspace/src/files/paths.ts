import { sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** What may be an export of NAV; for `.txt` and `.nav` the beginning of the file decides later (FMT-002). */
export const mayBeCal = (name: string) => /\.(?:txt|cal|nav)$/i.test(name);

export const isHidden = (name: string) => name.startsWith('.') || name === 'node_modules';

/** One way to write a path. On a Mac the disk may have `o` and `¨` where the editor sends `ö`; both open the file. */
export const normalized = (path: string) =>
  (process.platform === 'darwin' ? path.normalize('NFC') : path).replace(/^[A-Z]:/, (drive) => drive.toLowerCase());

/** The path of an address, written in one way, or else the address itself. VS Code writes `c%3A` where others write `C:`. */
export function fileOf(uri: string): string {
  try {
    return normalized(fileURLToPath(uri));
  } catch {
    return uri; // not on this computer, or never saved
  }
}

/** The address of a path. What is an address already, as of a document that has no file, stays. */
export const uriOf = (file: string) => (/^[A-Za-z][\w+.-]+:/.test(file) ? file : pathToFileURL(file).href);

export const isInside = (file: string, folder: string) => file.startsWith(folder.endsWith(sep) ? folder : folder + sep);

/** The folders around a file, the nearest first. */
export function* foldersAround(file: string): Generator<string> {
  for (let at = file.lastIndexOf(sep); at > 0; at = file.lastIndexOf(sep, at - 1)) {
    yield file.slice(0, at);
  }
}
