import { pathToFileURL } from 'node:url';
import type { Location, SymbolInformation } from 'vscode-languageserver/node';
import { SymbolKind } from 'vscode-languageserver/node';
import { type Binding, type Meaning, type ObjectDeclaration, findObject, fold, unpack } from '@cal/core';
import { type Found, type FoundFunction, type Index, fileOf } from './index.ts';

/** A document that asks: its address, and where an offset of its text stands. */
export interface Asker {
  uri: string;
  range(start: number, end: number): Location['range'];
}

export const uriOf = (file: string) => (/^[A-Za-z][\w+.-]+:/.test(file) ? file : pathToFileURL(file).href);
function there(f: Found, at: number, name: string): Location {
  const start = unpack(at);
  return { uri: uriOf(f.file), range: { start, end: { line: start.line, character: start.character + name.length } } };
}

/** Where the thing behind a name is declared. Two files may have the same object: both are offered (OBJ-080). */
export function places(meaning: Meaning, index: Index, asker: Asker): Location[] {
  const here = (at: number, name: string): Location[] =>
    at < 0 ? [] : [{ uri: asker.uri, range: asker.range(at, at + name.length) }];
  const mine = fileOf(asker.uri);
  /** The same member in every file that has the object. */
  function of(
    o: ObjectDeclaration,
    member: (o: ObjectDeclaration) => { at: number; name: string } | undefined,
  ): Location[] {
    const own = o.packed ? undefined : member(o);
    const found = own ? here(own.at, own.name) : [];
    if (!o.packed && o.at < 0) {
      return []; // of the platform
    }
    for (const f of index.objects(o.type, o.id)) {
      if (!o.packed && f.file === mine) {
        continue; // the text on the screen has said it
      }
      const m = member(f.object);
      if (m && m.at >= 0) {
        found.push(there(f, m.at, m.name));
      }
    }
    return found;
  }
  switch (meaning.is) {
    case 'variable': {
      const { at, name, type } = meaning.variable;
      if (at >= 0) {
        return here(at, name);
      }
      // `Rec` is written nowhere; what it stands for is.
      const table = type.kind === 'Record' && type.id !== undefined ? index.object('Table', type.id) : undefined;
      return table ? of(table, (o) => o) : [];
    }
    case 'field':
      return of(
        meaning.table,
        (o) =>
          o.fields.find((f) => f.id === meaning.field.id) ??
          o.fields.find((f) => fold(f.name) === fold(meaning.field.name)),
      );
    case 'function':
      return of(meaning.object, (o) => o.functions.find((f) => fold(f.name) === fold(meaning.function.name)));
    case 'object':
      return meaning.object ? of(meaning.object, (o) => o) : [];
    case 'column':
      return meaning.object
        ? of(meaning.object, (o) => o.columns.find((c) => fold(c.name) === fold(meaning.name)))
        : here(meaning.at, meaning.name);
    case 'control':
      return here(meaning.at, meaning.name);
    default:
      return [];
  }
}

/** Where the type of a name is declared: the table of a record, the page of a part (F-NAV-2). */
export function typePlaces(
  { meaning: m, type }: Binding,
  part: ObjectDeclaration,
  index: Index,
  asker: Asker,
): Location[] {
  const target =
    m.is === 'object' ? m.object : findObject(index, part, type.kind === 'Part' ? { ...type, kind: 'Page' } : type);
  return target
    ? places({ is: 'object', type: target.type, object: target, name: target.name, id: target.id }, index, asker)
    : [];
}
/** The table that somebody means who asks at this name: that of the record, of the field, or of the object around it (F-NAV-11). */
export function tableAt(
  name: Binding | undefined,
  part: ObjectDeclaration | undefined,
  index: Index,
): number | undefined {
  const m = name?.meaning;
  if (m?.is === 'object' && m.type === 'Table') {
    return m.id;
  }
  if (name?.type.kind === 'Record') {
    return name.type.id ?? (part && findObject(index, part, name.type)?.id);
  }
  if (m?.is === 'field') {
    return m.table.id;
  }
  if (m?.is === 'platform function' && m.table) {
    return m.table;
  }
  if (m?.is === 'function' && m.object.type === 'Table') {
    return m.object.id;
  }
  return part?.type === 'Table' ? part.id : part?.table || undefined;
}
/** Where a function is that the index knows. */
export const functionAt = (f: FoundFunction) => there(f, f.function.at, f.function.name);
/** The subscribers of an event, whether it is published by a function or by the platform (F-NAV-3, DCL-046). */
export function subscribers(m: Meaning, index: Index): FoundFunction[] {
  if (m.is === 'trigger event') {
    return index.subscribers(m.type, m.id, m.object?.name ?? '', m.event.name);
  }
  return m.is === 'function' && m.function.publishes
    ? index.subscribers(m.object.type, m.object.id, m.object.name, m.function.name)
    : [];
}

/** Work that may be long is done in pieces of so many milliseconds, so that a key never waits for it (Q-PER-4). */
export const SLICE = 10;
const TYPES = ['Table', 'Page', 'Report', 'Codeunit', 'Query', 'XMLport', 'MenuSuite', 'Form', 'Dataport'];
const KINDS: Record<string, SymbolKind> = {
  Table: SymbolKind.Struct,
  Page: SymbolKind.Interface,
  Report: SymbolKind.File,
  Codeunit: SymbolKind.Class,
  Query: SymbolKind.Array,
  XMLport: SymbolKind.Module,
  MenuSuite: SymbolKind.Namespace,
};
/** `Table 18 Customer`: VS Code drops what does not hold the letters that were typed, and `t18` is in it. */
export const titleOf = (o: { type: string; id: number; name: string }) => `${o.type} ${o.id} ${o.name}`;

/** How well a name fits what was typed: the smaller the better; undefined when it does not. */
function fit(name: string, wanted: string, words: string[]): number | undefined {
  const at = name.indexOf(wanted);
  if (at === 0) {
    return name.length === wanted.length ? 0 : 1;
  }
  if (at > 0) {
    return /[a-z0-9]/.test(name[at - 1]) ? 3 : 2;
  }
  return words.length > 1 && words.every((w) => name.includes(w)) ? 4 : undefined;
}
/** The type that the letters before a number or a name mean: `t`, `tab`, `cod`, `cu`. */
const typeFor = (letters: string) =>
  letters === 'cu'
    ? 'Codeunit'
    : letters === 'ms'
      ? 'MenuSuite'
      : TYPES.find((t) => t.toLowerCase().startsWith(letters));

export interface Hit {
  file: string;
  object: ObjectDeclaration;
  member?: { name: string; at: number };
  kind: 'object' | 'field' | 'function' | 'column';
  score: number;
}
/** Objects, and with `members` their fields and functions, by number or name: `t18`, `cod80`, `80`, `sales-post`, `tab customer` (F-NAV-7, F-WSP-6). */
export async function search(
  index: Index,
  query: string,
  members: boolean,
  stopped: () => boolean = () => false,
  most = 200,
): Promise<Hit[]> {
  const q = fold(query.trim().replace(/^"|"$/g, '')).replace(/\s+/g, ' ');
  if (!q) {
    return [];
  }
  const numbered = /^([a-z]*) ?(\d+)$/.exec(q);
  const type = numbered?.[1] ? typeFor(numbered[1]) : undefined;
  const number = numbered && (!numbered[1] || type) ? numbered[2] : undefined;
  const leading = /^([a-z]+) (.+)$/.exec(q);
  const only = leading && leading[1].length > 2 ? typeFor(leading[1]) : undefined;
  const words = q.split(/[ ._/-]+/).filter(Boolean);
  const hits: Hit[] = [];
  // Only as many as are shown are kept, so that a single letter in a large workspace does not collect half a million.
  const add = (h: Hit) => {
    hits.push(h);
    if (hits.length > most * 20) {
      hits.sort(order);
      hits.length = most;
    }
  };
  let since = performance.now();
  // In pieces, because every letter that is typed asks again (Q-PER-4). A list of its own: the index may change in between.
  for (const { file, object } of [...index.all()]) {
    if (performance.now() - since > SLICE) {
      await new Promise(setImmediate);
      if (stopped()) {
        return [];
      }
      since = performance.now();
    }
    let score: number | undefined;
    if (number && (!type || object.type === type)) {
      const id = `${object.id}`;
      if (id === number) {
        score = 0;
      } else if (id.startsWith(number)) {
        score = 2;
      }
    }
    if (score === undefined) {
      score = fit(fold(object.name), q, words);
    }
    if (score === undefined && only === object.type) {
      score = fit(fold(object.name), leading![2], words.slice(1));
    }
    if (score === undefined && fold(titleOf(object)).startsWith(q)) {
      score = 1;
    }
    if (score !== undefined) {
      add({ file, object, kind: 'object', score });
    }
    if (members) {
      for (const [kind, list] of [
        ['field', object.fields],
        ['function', object.functions],
        ['column', object.columns],
      ] as const) {
        for (const member of list) {
          const s = fit(fold(member.name), q, words);
          if (s !== undefined) {
            add({ file, object, member, kind, score: s + 0.5 });
          }
        }
      }
    }
  }
  return hits.sort(order).slice(0, most);
}
const order = (a: Hit, b: Hit) =>
  a.score - b.score ||
  (a.member ?? a.object).name.length - (b.member ?? b.object).name.length ||
  TYPES.indexOf(a.object.type) - TYPES.indexOf(b.object.type) ||
  a.object.id - b.object.id;

export function symbol({ file, object, member, kind }: Hit): SymbolInformation {
  const name = member?.name ?? titleOf(object);
  return {
    name,
    containerName: member ? titleOf(object) : undefined,
    location: there({ file, object }, member?.at ?? object.at, member?.name ?? object.name),
    kind:
      kind === 'object'
        ? (KINDS[object.type] ?? SymbolKind.Object)
        : kind === 'function'
          ? SymbolKind.Function
          : SymbolKind.Field,
  };
}
