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

/** Parts are joined by blanks. What has blanks or signs of its own stands in quotes. */
const PARTS = /(?:"[^"]*"|[^\s"])+/g;
const ALTERNATIVES = /(?:"[^"]*"|[^|"])*/g;
const NUMBER = /^\d+$/;
const RANGE = /^(\d*)\.\.(\d*)$/;
const OBJECT_TYPE = /^(table|page|report|codeunit|query|xmlport)$/;
const KIND = /^(object|field|function)$/;
const BRANCH = /^(unnamed|named|kept)$/;

/**
 * `50000..99999|37`, `<>0`, `*post*`, `table|page`, `field`, `<>kept`. All parts have to fit, and one of the alternatives in each. A text
 * says what cannot be understood: nobody may take it for a name that is not there.
 */
export function readFilter(written: string): UnusedFilter | string {
  if ((written.match(/"/g)?.length ?? 0) % 2) {
    return 'A quote is not closed.';
  }
  const filters: UnusedFilter[] = [];
  for (const part of written.match(PARTS) ?? []) {
    const filter = readPart(part);
    if (typeof filter === 'string') {
      return filter;
    }
    filters.push(filter);
  }
  return (thing) => filters.every((fits) => fits(thing));
}

function readPart(part: string): UnusedFilter | string {
  const alternatives: UnusedFilter[] = [];
  for (const one of alternativesOf(part)) {
    const isNot = one.startsWith('<>');
    const filter = readOne(isNot ? one.slice(2) : one);
    if (typeof filter === 'string') {
      return filter;
    }
    alternatives.push(isNot ? (thing) => !filter(thing) : filter);
  }
  return (thing) => alternatives.some((fits) => fits(thing));
}

/** At every `|` outside of quotes; an empty one stays, so that it is refused. */
function alternativesOf(part: string): string[] {
  const alternatives: string[] = [];
  for (let at = 0; at <= part.length; at++) {
    ALTERNATIVES.lastIndex = at;
    const one = ALTERNATIVES.exec(part)?.[0] ?? '';
    alternatives.push(one);
    at += one.length;
  }
  return alternatives;
}

function readOne(one: string): UnusedFilter | string {
  const quoted = /^"([^"]*)"$/.exec(one);
  if (quoted) {
    return byName(quoted[1]);
  }
  if (!one) {
    return 'Something is missing beside | or <>.';
  }
  if (NUMBER.test(one)) {
    return ({ object }) => object.id === Number(one);
  }
  const range = RANGE.exec(one);
  if (range && one !== '..') {
    const [from, to] = [Number(range[1]), range[2] ? Number(range[2]) : Infinity];
    return ({ object: { id } }) => id >= from && id <= to;
  }
  if (/^[\d.]+$|\d\.\.|\.\.\d/.test(one)) {
    return `'${one}' is no number. Write 50000..99999, 37|38 or <>0.`;
  }
  if (/[&<>="]/.test(one)) {
    return `'${one}' is not understood. A blank joins two filters, and a name with signs stands in quotes.`;
  }
  return byWord(one.toLowerCase()) ?? byName(one);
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

/** By the name of the thing or of its object: `*` is any text and `?` any letter, and upper and lower case are the same. */
function byName(written: string): UnusedFilter {
  const pattern = written
    .replace(/^@/, '')
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replaceAll('*', '.*')
    .replaceAll('?', '.');
  const wanted = new RegExp(`^${pattern}$`, 'iu');
  return ({ name, object }) => wanted.test(name) || wanted.test(object.name);
}
