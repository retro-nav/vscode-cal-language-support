// Which files belong to a project: `Objects/**/*.cal`, from the folder of its rule file on.

import { foldCase } from '../../platform/platform.ts';

const CAL_FILE = /^(?:cal|txt|nav)$/i;
/** The extension of a last part such as `*.cal`; none when that has a wildcard itself. */
const EXTENSION = /[*?].*\.([^.*?]+)$/;

/** Written once, `\` and a letter are a line break or a tab in JSON. */
const NO_SEPARATOR = /[\\\u0000-\u001f]/;

/** What is wrong with a pattern, in words for its author; undefined when it can be used. */
export function patternMistake(written: string): string | undefined {
  const parts = written.split('/');
  const extension = EXTENSION.exec(parts[parts.length - 1])?.[1];
  if (!written.trim()) {
    return 'Write a folder or a pattern: "Objects/**/*.cal".';
  }
  if (NO_SEPARATOR.test(written)) {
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

/** The names in a path, in the way in which patterns compare them: upper and lower case make no difference, so that every system finds the same files. */
export const pathParts = (path: string): string[] =>
  foldCase(path.normalize('NFC'))
    .split('/')
    .filter((part) => part && part !== '.');

export class FilePattern {
  private readonly parts: ((name: string) => boolean)[];
  /** The numbers of the parts that are `**`. */
  private readonly anyFolders: ReadonlySet<number>;

  constructor(written: string) {
    const parts = pathParts(written);
    const all = [...parts, ...inFolder(written, parts.at(-1) ?? '')];
    this.parts = all.map(comparison);
    this.anyFolders = new Set(all.flatMap((part, i) => (part === '**' ? [i] : [])));
  }

  /** The path of a file from the folder of the rule file on. */
  fits(path: readonly string[]): boolean {
    return this.follow(path).at(this.parts.length)?.at(-1) === path.length;
  }

  /** Whether files in this folder may fit. */
  mayFitIn(folder: readonly string[]): boolean {
    const last = this.parts.length - 1;
    const reached = this.follow(folder).findIndex((used) => used.at(-1) === folder.length);
    return reached >= 0 && (reached <= last || this.anyFolders.has(last));
  }

  private follow(path: readonly string[]): number[][] {
    return follow(this.parts.length, path.length, {
      isAnyNumber: (part) => this.anyFolders.has(part),
      fits: (part, name) => this.parts[part](path[name]),
    });
  }
}

/** What ends with `/` is a folder, and a last name without wildcards may be one: then all that is in it is meant. */
function inFolder(written: string, last: string): string[] {
  if (written.endsWith('/')) {
    return ['**', '*'];
  }
  return /[*?]/.test(last) ? [] : ['**'];
}

/** Most names have no wildcards, and comparing them has to be quick: there may be 10,000 files (Q-PER-4). */
function comparison(part: string): (name: string) => boolean {
  if (!/[*?]/.test(part)) {
    return (name) => name === part;
  }
  const wanted = [...part];
  return (name) => {
    const letters = [...name];
    const steps = follow(wanted.length, letters.length, {
      isAnyNumber: (i) => wanted[i] === '*',
      fits: (i, letter) => wanted[i] === '?' || wanted[i] === letters[letter],
    });
    return steps.at(wanted.length)?.at(-1) === letters.length;
  };
}

interface Wildcards {
  /** This part stands for any number of items, also for none. */
  isAnyNumber(part: number): boolean;
  fits(part: number, item: number): boolean;
}

/**
 * How many items may be used up before the first part, and after each one. It ends early where nothing fits any more. All possibilities are
 * followed at once: trying one after the other would take for ever with many wildcards (Q-COR-3).
 */
function follow(parts: number, items: number, { isAnyNumber, fits }: Wildcards): number[][] {
  let used = [0];
  const steps = [used];
  for (let part = 0; part < parts && used.length; part++) {
    const [least] = used;
    used = isAnyNumber(part)
      ? Array.from({ length: items - least + 1 }, (_, i) => least + i)
      : used.filter((count) => count < items && fits(part, count)).map((count) => count + 1);
    steps.push(used);
  }
  return steps;
}
