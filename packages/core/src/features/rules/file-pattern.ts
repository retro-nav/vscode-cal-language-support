// Which files belong to a project: `Objects/**/*.cal`, from the folder of its rule file on.

import { foldCase } from '../../platform/platform.ts';

const CAL_FILE = /^(?:cal|txt|nav)$/i;
/** The extension of a last part such as `*.cal`; none when that has a wildcard itself. */
const EXTENSION = /[*?].*\.([^.*?]+)$/;

/** What is wrong with a pattern, in words for its author; undefined when it can be used. */
export function patternMistake(written: string): string | undefined {
  const parts = written.split('/');
  const extension = EXTENSION.exec(parts[parts.length - 1])?.[1];
  if (!written.trim()) {
    return 'Write a folder or a pattern: "Objects/**/*.cal".';
  }
  if (written.includes('\\')) {
    return 'Write / between folders, on every system.';
  }
  if (/^(?:\/|[A-Za-z]:)/.test(written) || parts.includes('..')) {
    return 'Begin at the folder of this file; nothing outside of it can be named.';
  }
  if (written.startsWith('!') || /[{}]/.test(written)) {
    return 'Only *, ** and ? have a meaning here. Write several patterns instead of braces; nothing can be left out with !.';
  }
  if (parts.some((part) => part.includes('**') && part !== '**')) {
    return 'Between two / only ** alone means any number of folders.';
  }
  if (extension && !CAL_FILE.test(extension)) {
    return `Files with .${extension} are never read as C/AL, only .cal, .txt and .nav.`;
  }
  return undefined;
}

/** Upper and lower case make no difference, so that every system finds the same files. */
export class FilePattern {
  /** The letters of each name; `**` stays as it is. */
  private readonly parts: (string[] | '**')[];

  constructor(written: string) {
    const parts = partsOf(written);
    const last = parts.at(-1) ?? '';
    // A name without wildcards may be that of a folder, and then all that is in it is meant.
    const all = /[*?]/.test(last) ? parts : [...parts, '**'];
    this.parts = all.map((part) => (part === '**' ? part : [...part]));
  }

  /** The path of a file from the folder of the rule file on, with `/`. */
  fits(path: string): boolean {
    return fitsAll(this.parts, partsOf(path), {
      isAnyNumber: (part) => part === '**',
      fitsOne: (part, name) =>
        fitsAll([...part], [...name], {
          isAnyNumber: (letter) => letter === '*',
          fitsOne: (letter, wanted) => letter === '?' || letter === wanted,
        }),
    });
  }
}

const partsOf = (path: string) =>
  foldCase(path.normalize('NFC'))
    .split('/')
    .filter((part) => part && part !== '.');

interface Wildcards<Part, Item> {
  /** This part stands for any number of items, also for none. */
  isAnyNumber(part: Part): boolean;
  fitsOne(part: Part, item: Item): boolean;
}

/** Follows all possibilities at once: trying one after the other would take for ever with many wildcards (Q-COR-3). */
function fitsAll<Part, Item>(parts: Part[], items: Item[], { isAnyNumber, fitsOne }: Wildcards<Part, Item>): boolean {
  /** How many items may be used up by the parts so far. */
  let used = [0];
  for (const part of parts) {
    if (!used.length) {
      return false;
    }
    used = isAnyNumber(part)
      ? Array.from({ length: items.length - used[0] + 1 }, (_, i) => used[0] + i)
      : used.filter((count) => count < items.length && fitsOne(part, items[count])).map((count) => count + 1);
  }
  return used.at(-1) === items.length;
}
