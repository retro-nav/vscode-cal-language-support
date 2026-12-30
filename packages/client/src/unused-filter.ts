/** What the language server says about something that nothing uses. */
export interface UnusedThing {
  kind: 'object' | 'field' | 'function';
  /** The object that it is, or belongs to. */
  object: { type: string; id: number; name: string };
  /** Of an object or field. */
  id?: number;
  name: string;
  state: 'unnamed' | 'named only';
  /** Why it is kept all the same. */
  kept?: 'platform' | 'publisher' | 'external' | 'notification' | 'copied' | 'number' | 'text';
  file: number;
  line: number;
  character: number;
  length: number;
  isOurs: boolean;
}
export type Branch = 'unnamed' | 'named' | 'kept';
export type UnusedFilter = (thing: UnusedThing) => boolean;

export function branchOf({ state, kept }: UnusedThing): Branch {
  if (kept) {
    return 'kept';
  }
  return state === 'unnamed' ? 'unnamed' : 'named';
}

/** Parts are joined by blanks. A name with blanks stands in quotes. */
const PARTS = /"[^"]*"|[^\s"]+/g;
const NUMBER = /^(?:<>)?\d+$/;
const RANGE = /^(\d*)\.\.(\d*)$/;
const OBJECT_TYPE = /^(table|page|report|codeunit|query|xmlport)$/;
const KIND = /^(object|field|function)$/;
const BRANCH = /^(unnamed|named|kept)$/;

/** `50000..99999|37`, `<>0`, `*post*`, `table`, `field`, `kept`. All parts have to fit. A text says what cannot be understood. */
export function readFilter(written: string): UnusedFilter | string {
  const filters: UnusedFilter[] = [];
  if ((written.match(/"/g)?.length ?? 0) % 2) {
    return 'A quote is not closed.';
  }
  for (const part of written.match(PARTS) ?? []) {
    const filter = part.startsWith('"') ? byName(part.slice(1, -1)) : readPart(part);
    if (typeof filter === 'string') {
      return filter;
    }
    filters.push(filter);
  }
  return (thing) => filters.every((fits) => fits(thing));
}

function readPart(part: string): UnusedFilter | string {
  const alternatives = part.split('|');
  if (alternatives.every((one) => NUMBER.test(one) || (RANGE.test(one) && one !== '..'))) {
    return byNumber(alternatives);
  }
  if (/^(<>)?[\d.|]+$|^[<>=]+(?:\d|$)|\d\.\.|\.\.\d/.test(part)) {
    return `'${part}' is no filter for numbers. Write 50000..99999, 37|38 or <>0.`;
  }
  const word = part.toLowerCase();
  return byWord(word) ?? byName(part);
}

function byWord(word: string): UnusedFilter | undefined {
  if (OBJECT_TYPE.test(word)) {
    return ({ object }) => object.type.toLowerCase() === word;
  }
  if (KIND.test(word)) {
    return ({ kind }) => kind === word;
  }
  return BRANCH.test(word) ? (thing) => branchOf(thing) === word : undefined;
}

/** By the number of the object, as it stands in the list. */
const byNumber =
  (alternatives: string[]): UnusedFilter =>
  ({ object }) =>
    alternatives.some((one) => fitsNumber(object.id, one));

function fitsNumber(id: number, one: string): boolean {
  const range = RANGE.exec(one);
  if (range) {
    return id >= Number(range[1]) && id <= (range[2] ? Number(range[2]) : Infinity);
  }
  return one.startsWith('<>') ? id !== Number(one.slice(2)) : id === Number(one);
}

/** By the name of the thing or of its object, as NAV compares: `*` is any text, `?` any letter, and capitals only count for nothing. */
function byName(written: string): UnusedFilter {
  const alternatives = written.split('|').map((one) => {
    const isNot = one.startsWith('<>');
    const pattern = (isNot ? one.slice(2) : one)
      .replace(/^@/, '')
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replaceAll('*', '.*')
      .replaceAll('?', '.');
    return { isNot, pattern: new RegExp(`^${pattern}$`, 'iu') };
  });
  return ({ name, object }) =>
    alternatives.some(({ isNot, pattern }) => isNot !== [name, object.name].some((text) => pattern.test(text)));
}
