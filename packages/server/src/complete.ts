import {
  type CompletionItem,
  CompletionItemKind,
  CompletionItemTag,
  InsertTextFormat,
  InsertTextMode,
  type Range,
} from 'vscode-languageserver/node';
import {
  type PlatformProperty,
  type PropertyAt,
  type ValueOffer,
  columnOf,
  propertyNames,
  unquoted,
  STATEMENTS,
  type Snippet,
  type TypeAt,
  VARIABLE_TYPES,
  functionSnippets,
  newLocal,
  subscriber,
  typeWord,
  variableName,
  type functionAt,
  type CalDocument,
  type Edit,
  type Binding,
  type Bound,
  type Completion,
  type ObjectDeclaration,
  fold,
  inCode,
  systemTables,
} from '@cal/core';
import type { Index } from './index.ts';

/** More than this helps nobody; the rest comes when more is typed. */
const MOST = 500;
const KINDS: Record<string, CompletionItemKind> = {
  variable: CompletionItemKind.Variable,
  field: CompletionItemKind.Field,
  function: CompletionItemKind.Function,
  'platform function': CompletionItemKind.Method,
  option: CompletionItemKind.EnumMember,
  column: CompletionItemKind.Field,
  control: CompletionItemKind.Property,
  word: CompletionItemKind.Keyword,
};
const LOCAL = {
  local: 'local',
  parameter: 'parameter',
  'return value': 'return value',
  global: 'global',
  'data item': 'data item',
  element: 'element',
  system: 'platform',
};

/** Where a name comes from, in a few words (F-CMP-3). */
function origin({ meaning: m, reason }: Bound): string {
  const through = reason === 'with' ? ' (WITH)' : '';
  switch (m.is) {
    case 'variable':
      return LOCAL[m.variable.scope];
    case 'field':
      return m.table.name + through;
    case 'function':
      return m.object.name + through;
    case 'platform function':
      return `platform${through}`;
    case 'option':
      return `${m.ordinal}`;
    case 'column':
      return m.object?.name ?? 'column';
    case 'control':
      return 'control';
    default:
      return '';
  }
}
/** What follows the name in the list. */
function detail({ meaning: m, type }: Bound): string | undefined {
  switch (m.is) {
    case 'variable':
      return m.variable.constant ? ' : TextConst' : ` : ${m.variable.written ?? type.kind}`;
    case 'field':
      return ` : ${m.field.type.trim()}`;
    case 'function':
      return `(${m.function.parameters.map((p) => p.name).join(';')})`;
    default:
      return undefined;
  }
}
/** Are the letters all there, in this order? The editor draws the same line, and drops the rest. */
function holds(name: string, typed: string): boolean {
  let at = 0;
  for (const c of typed) {
    if (c === ' ') {
      continue;
    }
    at = name.indexOf(c, at) + 1;
    if (!at) {
      return false;
    }
  }
  return true;
}
const rank = (name: string, typed: string) => {
  const at = name.indexOf(typed);
  return at === 0 ? 0 : at > 0 ? 1 : 2;
};

/** One line of the list, and what is behind it. */
export interface Entry {
  name: string;
  bound?: Bound;
  object?: ObjectDeclaration;
  /** What is written instead of the name, and what is compared with the typed letters. */ insert?: string;
  filter?: string;
  description?: string;
  detail?: string;
  snippet?: boolean /** Another change that comes with it. */;
  also?: Edit /** The next list is wanted at once. */;
  next?: boolean;
  /** Another part of the text than the rest of the list replaces. */ at?: { start: number; end: number };
  kind?: CompletionItemKind /** For the text beside the list. */;
  property?: PlatformProperty;
  element?: string;
}
export function entries(c: Completion, index: Index): { list: Entry[]; more: boolean } {
  const typed = fold(c.typed);
  let all: Entry[] = c.names.map(({ name, ...bound }) => ({ name, bound }));
  if (c.objects) {
    const seen = new Set<string>();
    const add = (o: ObjectDeclaration) => {
      const key = fold(o.name);
      if (o.type === c.objects && o.name && !seen.has(key)) {
        seen.add(key);
        all.push({ name: o.name, object: o });
      }
    };
    for (const { object } of index.all()) {
      add(object);
    }
    if (c.objects === 'Table') {
      for (const o of systemTables()) {
        add(o);
      }
    }
  }
  all.push(...c.words.map((name) => ({ name })));
  if (all.length <= MOST) {
    return { list: all, more: false };
  }
  // Chosen before the list is cut: the wanted one may be the last of thousands.
  all = all
    .filter((e) => holds(fold(e.name), typed))
    .map((e, i) => ({ e, i, r: rank(fold(e.name), typed) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.e);
  return { list: all.slice(0, MOST), more: true };
}

/** Letters that must be typed before objects without a variable are offered: with fewer there would be hundreds. */
const LETTERS = 2;
const MOST_NEW = 50;
/** Objects that no variable names yet, each with the variable it needs (F-CMP-6). */
export function undeclared(doc: CalDocument, c: Completion, index: Index, offset: number): Entry[] {
  if (c.after !== 'nothing' || c.quoted || !c.names.length || c.typed.length < LETTERS) {
    return [];
  }
  const add = newLocal(doc, offset);
  const typed = fold(c.typed);
  if (!add) {
    return [];
  }
  const taken = new Set(c.names.map((n) => fold(n.name)));
  const has = new Set<string>();
  const seen = new Set<string>();
  for (const { meaning: m } of c.names) {
    if (m.is === 'variable' && m.variable.scope !== 'system') {
      has.add(`${m.variable.type.kind} ${m.variable.type.id}`);
    }
  }
  const found: (Entry & { r: number })[] = [];
  const look = (o: ObjectDeclaration) => {
    const type = `${typeWord(o)} ${o.id}`;
    if (!NAMED.has(o.type) || has.has(type) || seen.has(type)) {
      return;
    }
    const r = rank(fold(o.name.replace(/[^\p{L}\p{N}]+/gu, '')), typed);
    if (r === 2) {
      return;
    }
    seen.add(type);
    // Letters outside a–z would need quotes, whatever number follows; such a name is the author's own business.
    if (/\W/.test(variableName(o.name, () => false))) {
      return;
    }
    const name = variableName(o.name, (n) => taken.has(fold(n)) || inCode(n) !== n);
    found.push({
      name,
      object: o,
      insert: name,
      detail: ` : ${type}`,
      description: 'new variable',
      also: add(name, type),
      r,
    });
  };
  for (const { object } of index.all()) {
    look(object);
  }
  for (const o of systemTables()) {
    look(o);
  }
  return found.sort((a, b) => a.r - b.r || a.name.length - b.name.length).slice(0, MOST_NEW);
}
const NAMED = new Set(['Table', 'Codeunit', 'Page', 'Report', 'XMLport', 'Query']);

const ofSnippet = (s: Snippet): Entry => ({ name: s.label, insert: s.text, snippet: true, description: s.from });
export function statements(doc: CalDocument, c: Completion): Entry[] {
  if (!c.statement) {
    return [];
  }
  // No semicolon stands before the ELSE of an IF (STM-002); before that of a CASE it may be missing.
  const last = /^(?:\s|\/\/[^\r\n]*(?:[\r\n]|$)|\{[^}]*\})*ELSE\b/i.test(doc.text.slice(c.end, c.end + 2000));
  return STATEMENTS.map((s) => ofSnippet(last ? { ...s, text: s.text.replace(/;$/, '') } : s));
}

/** Types, and objects by their name, which are written as numbers (F-CMP-6). */
export function types(at: TypeAt, index: Index): { list: Entry[]; more: boolean } {
  const typed = fold(at.typed.replace(/^"/, ''));
  const number = /^\d+$/.test(typed);
  const found: (Entry & { r: number })[] = [];
  const seen = new Set<string>();
  const list: Entry[] = at.objects
    ? []
    : VARIABLE_TYPES.map((name) => ({
        name,
        insert:
          name === 'ARRAY'
            ? 'ARRAY [${1:10}] OF '
            : name === 'TextConst'
              ? "TextConst 'ENU=$1'"
              : name in WITH_OBJECT || name === 'TEMPORARY'
                ? `${name} `
                : name,
        snippet: name === 'ARRAY' || name === 'TextConst',
        next: name in WITH_OBJECT || name === 'TEMPORARY',
      }));
  const look = (o: ObjectDeclaration) => {
    if (at.objects ? o.type !== at.objects : !NAMED.has(o.type)) {
      return;
    }
    const key = `${o.type} ${o.id}`;
    const name = fold(o.name);
    const r = number ? (`${o.id}`.startsWith(typed) ? 0 : 2) : rank(name, typed);
    if (seen.has(key) || (typed && r === 2 && (number || !holds(name, typed)))) {
      return;
    }
    seen.add(key);
    found.push({
      name: o.name,
      object: o,
      r,
      insert: at.objects ? `${o.id}` : `${typeWord(o)} ${o.id}`,
      filter: `${at.typed.startsWith('"') ? '"' : ''}${number ? `${o.id} ` : ''}${o.name}`,
    });
  };
  if (at.objects || at.typed.length >= LETTERS) {
    for (const { object } of index.all()) {
      look(object);
    }
    if (!at.objects || at.objects === 'Table') {
      for (const o of systemTables()) {
        look(o);
      }
    }
  }
  found.sort((a, b) => a.r - b.r || (typed ? a.name.length - b.name.length : 0) || a.object!.id - b.object!.id);
  return { list: [...list, ...found.slice(0, MOST)], more: true };
}
const WITH_OBJECT: Record<string, true> = {
  Record: true,
  Codeunit: true,
  Page: true,
  Report: true,
  XMLport: true,
  Query: true,
  TestPage: true,
  TestRequestPage: true,
};

/** New functions, and subscribers of every event that is published (F-CMP-7). */
export function functions(
  at: NonNullable<ReturnType<typeof functionAt>>,
  index: Index,
): { list: Entry[]; more: boolean } {
  const typed = fold(at.typed.replace('[', ''));
  const all = [...functionSnippets(at.object, at.number)];
  const seen = new Set<string>();
  if (at.object === 'Codeunit') {
    for (const { object } of index.all()) {
      for (const f of object.functions) {
        const key = `${object.type} ${object.id} ${fold(f.name)}`;
        if (f.publishes && !seen.has(key)) {
          seen.add(key);
          all.push(subscriber(object, f, at.number));
        }
      }
    }
  }
  const fits = all.filter((s) => holds(fold(s.label), typed));
  return {
    list: fits.slice(0, MOST).map((s) => ({
      ...ofSnippet(s),
      filter: at.typed.startsWith('[') ? `[${s.label.replace('[', '')}` : s.label.replace(/[[\]]/g, ''),
    })),
    more: fits.length > MOST,
  };
}

export function item(
  { name, bound, object, insert, filter, description, detail: more, snippet, next, kind }: Entry,
  n: number,
  quoted: boolean,
  range: Range,
  data: unknown,
): CompletionItem {
  const m = bound?.meaning;
  const broken =
    m?.is === 'platform function' && m.function.name === 'BREAK' && !m.function.owners.includes('DEBUGGER'); // LEX-012
  const written = insert ?? (broken ? name : bound || object ? inCode(name.trim() ? name.trim() : name) : name);
  const label = name.trim() ? name : '" "';
  const gone = bound?.meaning.is === 'field' && bound.meaning.field.obsolete;
  return {
    label,
    kind:
      kind ??
      (snippet
        ? CompletionItemKind.Snippet
        : object
          ? CompletionItemKind.Module
          : bound
            ? KINDS[bound.meaning.is]
            : CompletionItemKind.Keyword),
    data,
    labelDetails: {
      detail: more ?? (bound && detail(bound)),
      description: description ?? (object ? `${object.type} ${object.id}` : bound && origin(bound)),
    },
    // The editor compares with what is typed, and that begins with the quote.
    filterText: filter ?? (quoted ? `"${name}"` : name),
    sortText: String(n).padStart(5, '0'),
    textEdit: { range, newText: quoted && !written.startsWith('"') ? `"${written}"` : written },
    ...(gone && { tags: [CompletionItemTag.Deprecated] }),
    ...(snippet && {
      insertTextFormat: InsertTextFormat.Snippet,
      ...(kind && { insertTextMode: InsertTextMode.asIs }),
    }),
    ...(next && { command: { title: '', command: 'editor.action.triggerSuggest' } }),
  };
}
/** Properties and triggers that this element can still get (F-CMP-5, F-CMP-7). */
export function propertyEntries(doc: CalDocument, at: PropertyAt): Entry[] {
  const { properties, triggers } = propertyNames(at);
  const has = doc.text[at.end] === '=';
  const column = columnOf(doc, at.start);
  return [
    ...properties.map(
      (p): Entry => ({
        name: p.name,
        insert: has ? p.name : `${p.name}=`,
        kind: CompletionItemKind.Property,
        next: !has,
        property: p,
        element: at.element,
      }),
    ),
    // Its END stands under its BEGIN, whatever stands before the name on this line.
    ...(has
      ? []
      : triggers.map(({ name }): Entry => {
          const under = ' '.repeat(column + name.length + 1);
          return {
            name,
            insert: `${name}=BEGIN\n${under}  $0\n${under}END;\n`,
            snippet: true,
            kind: CompletionItemKind.Event,
            description: 'trigger',
          };
        })),
  ];
}
/** What can stand in the value of a property (F-CMP-5). */
export function valueEntries(
  doc: CalDocument,
  offer: ValueOffer,
  spaced: boolean,
  index: Index,
): { list: Entry[]; more: boolean } {
  const quote = doc.text[offer.start] === '"' ? '"' : '';
  const typed = fold(unquoted(offer.typed).replace(/^"/, '').trim());
  const all: Entry[] = [];
  const add = (e: Entry) => all.push(quote ? { ...e, filter: `"${e.filter ?? e.name}` } : e);
  for (const name of offer.values) {
    add({ name, insert: name, kind: CompletionItemKind.EnumMember });
  }
  // Names of fields stand here without quotes, whatever they hold (PRP-002).
  for (const f of offer.fields?.fields ?? []) {
    add({
      name: f.name,
      insert: f.name,
      bound: { meaning: { is: 'field', table: offer.fields!, field: f }, reason: 'member', type: { kind: '' } },
    });
  }
  for (const name of offer.records ?? []) {
    add({ name, insert: name, kind: CompletionItemKind.Variable });
  }
  if (offer.objects) {
    const { types, as } = offer.objects;
    const seen = new Set<string>();
    const look = (o: ObjectDeclaration) => {
      if (!types.includes(o.type) || !o.name || seen.has(`${o.type} ${o.id}`)) {
        return;
      }
      seen.add(`${o.type} ${o.id}`);
      const insert =
        as === 'number'
          ? `${o.id}`
          : as === 'joined'
            ? `${o.type}${o.id}`
            : as === 'spaced'
              ? `${o.type} ${o.id}`
              : as === 'permission'
                ? `TableData ${o.id}${doc.text[offer.end] === '=' ? '' : '='}`
                : /^\w+$/.test(o.name)
                  ? o.name
                  : `"${o.name}"`;
      add({ name: o.name, object: o, insert, filter: `${o.name} ${o.id} ${as === 'name' ? '' : insert}` });
    };
    for (const { object } of index.all()) {
      look(object);
    }
    if (types.includes('Table')) {
      for (const o of systemTables()) {
        look(o);
      }
    }
  }
  const at = { start: offer.wordStart, end: offer.wordEnd };
  const words = offer.words.map(
    (w): Entry =>
      /^\s*\(/.test(doc.text.slice(offer.wordEnd, offer.wordEnd + 20)) || w === 'ELSE'
        ? { name: w, at }
        : {
            name: w,
            at,
            insert: w === 'IF' ? 'IF ($1) $0' : `${w}${spaced && w === 'WHERE' ? ' ' : ''}($0)`,
            snippet: true,
            kind: CompletionItemKind.Keyword,
          },
  );
  if (all.length <= MOST) {
    return { list: [...all, ...words], more: false };
  }
  const best = all
    .map((e, i) => ({ e, i, text: fold(e.filter ?? e.name) }))
    .filter((x) => holds(x.text, typed))
    .map((x) => ({ ...x, r: rank(x.text, typed) }))
    .sort((a, b) => a.r - b.r || a.i - b.i);
  return { list: [...best.slice(0, MOST).map((x) => x.e), ...words], more: true };
}
/** An entry as a name in the text, for the words of a hover. */
export function asBinding({ bound, object }: Entry): Binding | undefined {
  if (object) {
    return {
      meaning: { is: 'object', type: object.type, object, name: object.name, id: object.id },
      reason: 'member',
      type: { kind: '' },
      start: 0,
      end: 0,
    };
  }
  return bound && { ...bound, start: 0, end: 0 };
}
