import { type SymbolInformation, SymbolKind } from 'vscode-languageserver/node';
import { type ObjectDeclaration, foldCase } from '@cal/core';
import type { Found, Index } from './index.ts';
import { locationOf } from './location.ts';

/** Work that may be long is done in pieces of so many milliseconds, so that a key never waits for it (Q-PER-4). */
export const SLICE_MS = 10;
const MAX_HITS = 200;
/** Shorter words before a name are more likely a part of it. */
const MIN_TYPE_LETTERS = 3;
const TYPES = ['Table', 'Page', 'Report', 'Codeunit', 'Query', 'XMLport', 'MenuSuite', 'Form', 'Dataport'];
/** Abbreviations that are no beginning of their type. */
const ABBREVIATIONS = new Map([
  ['cu', 'Codeunit'],
  ['ms', 'MenuSuite'],
]);
const KINDS: Record<string, SymbolKind | undefined> = {
  Table: SymbolKind.Struct,
  Page: SymbolKind.Interface,
  Report: SymbolKind.File,
  Codeunit: SymbolKind.Class,
  Query: SymbolKind.Array,
  XMLport: SymbolKind.Module,
  MenuSuite: SymbolKind.Namespace,
};
/** The smaller the better. */
const SCORE = { exact: 0, begins: 1, beginsNumber: 2, beginsWord: 2, contains: 3, holdsWords: 4 } as const;
/** An object comes before a member that fits as well. */
const MEMBER_PENALTY = 0.5;

export interface Hit {
  file: string;
  object: ObjectDeclaration;
  member?: { name: string; at: number };
  kind: 'object' | 'field' | 'function' | 'column';
  score: number;
}
interface Query {
  text: string;
  words: string[];
  /** `t18`, `80` */
  number?: { digits: string; type?: string };
  /** `tab customer` */
  typed?: { type: string; text: string; words: string[] };
}

/** `Table 18 Customer`: VS Code drops what does not hold the letters that were typed, and `t18` is in it. */
export const titleOf = ({ type, id, name }: { type: string; id: number; name: string }) => `${type} ${id} ${name}`;

/** The type that the letters before a number or a name mean: `t`, `tab`, `cod`, `cu`. */
const typeFor = (letters: string) =>
  ABBREVIATIONS.get(letters) ?? TYPES.find((type) => type.toLowerCase().startsWith(letters));

function parseQuery(query: string): Query | undefined {
  const text = foldCase(query.trim().replace(/^"|"$/g, '')).replace(/\s+/g, ' ');
  if (!text) {
    return undefined;
  }
  const words = text.split(/[ ._/-]+/).filter(Boolean);
  return { text, words, number: parseNumber(text), typed: parseTyped(text, words) };
}

function parseNumber(text: string): Query['number'] {
  const [, letters, digits] = /^([a-z]*) ?(\d+)$/.exec(text) ?? [];
  if (!digits) {
    return undefined;
  }
  const type = letters ? typeFor(letters) : undefined;
  return letters && !type ? undefined : { digits, type };
}

function parseTyped(text: string, words: string[]): Query['typed'] {
  const [, letters, name] = /^([a-z]+) (.+)$/.exec(text) ?? [];
  if (!letters || letters.length < MIN_TYPE_LETTERS) {
    return undefined;
  }
  const type = typeFor(letters);
  return type ? { type, text: name, words: words.slice(1) } : undefined;
}

/** How well a name fits what was typed; undefined when it does not. */
function nameScore(name: string, { text, words }: Pick<Query, 'text' | 'words'>): number | undefined {
  const at = name.indexOf(text);
  if (at === 0) {
    return name.length === text.length ? SCORE.exact : SCORE.begins;
  }
  if (at > 0) {
    return /[a-z0-9]/.test(name[at - 1]) ? SCORE.contains : SCORE.beginsWord;
  }
  return words.length > 1 && words.every((word) => name.includes(word)) ? SCORE.holdsWords : undefined;
}

function numberScore({ type, id }: ObjectDeclaration, number: Query['number']): number | undefined {
  if (!number || (number.type && number.type !== type)) {
    return undefined;
  }
  const digits = `${id}`;
  if (digits === number.digits) {
    return SCORE.exact;
  }
  return digits.startsWith(number.digits) ? SCORE.beginsNumber : undefined;
}

function objectScore(object: ObjectDeclaration, query: Query): number | undefined {
  const name = foldCase(object.name);
  const { typed } = query;
  return (
    numberScore(object, query.number) ??
    nameScore(name, query) ??
    (typed?.type === object.type ? nameScore(name, typed) : undefined) ??
    (foldCase(titleOf(object)).startsWith(query.text) ? SCORE.begins : undefined)
  );
}

const byScore = (a: Hit, b: Hit) =>
  a.score - b.score ||
  (a.member ?? a.object).name.length - (b.member ?? b.object).name.length ||
  TYPES.indexOf(a.object.type) - TYPES.indexOf(b.object.type) ||
  a.object.id - b.object.id;

/** Only about as many as are shown are kept, so that a single letter in a large workspace does not collect half a million. */
class BestHits {
  private readonly hits: Hit[] = [];

  add(hit: Hit) {
    this.hits.push(hit);
    if (this.hits.length > MAX_HITS * 20) {
      this.cut();
    }
  }
  cut(): Hit[] {
    this.hits.sort(byScore);
    this.hits.splice(MAX_HITS);
    return this.hits;
  }
}

function addMembers({ file, object }: Found, query: Query, best: BestHits) {
  const lists = [
    ['field', object.fields],
    ['function', object.functions],
    ['column', object.columns],
  ] as const;
  for (const [kind, members] of lists) {
    for (const member of members) {
      const score = nameScore(foldCase(member.name), query);
      if (score !== undefined) {
        best.add({ file, object, member, kind, score: score + MEMBER_PENALTY });
      }
    }
  }
}

/** Objects, and with `members` their fields and functions, by number or name: `t18`, `cod80`, `80`, `sales-post`, `tab customer` (F-NAV-7, F-WSP-6). */
export async function search(
  index: Index,
  text: string,
  members: boolean,
  stopped: () => boolean = () => false,
): Promise<Hit[]> {
  const query = parseQuery(text);
  if (!query) {
    return [];
  }
  const best = new BestHits();
  let since = performance.now();
  // In pieces, because every letter that is typed asks again (Q-PER-4). A list of its own: the index may change in between.
  for (const found of [...index.all()]) {
    if (performance.now() - since > SLICE_MS) {
      await new Promise(setImmediate);
      if (stopped()) {
        return [];
      }
      since = performance.now();
    }
    const score = objectScore(found.object, query);
    if (score !== undefined) {
      best.add({ ...found, kind: 'object', score });
    }
    if (members) {
      addMembers(found, query, best);
    }
  }
  return best.cut();
}

function symbolKind({ kind, object }: Hit): SymbolKind {
  switch (kind) {
    case 'object':
      return KINDS[object.type] ?? SymbolKind.Object;
    case 'function':
      return SymbolKind.Function;
    case 'field':
    case 'column':
      return SymbolKind.Field;
  }
}

export function symbolInformation(hit: Hit): SymbolInformation {
  const { object, member } = hit;
  return {
    name: member?.name ?? titleOf(object),
    containerName: member && titleOf(object),
    location: locationOf(hit, member ?? object),
    kind: symbolKind(hit),
  };
}
