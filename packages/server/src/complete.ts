import { type CompletionItem, CompletionItemKind, CompletionItemTag, type Range } from 'vscode-languageserver/node';
import { type Binding, type Bound, type Completion, type ObjectDeclaration, fold, inCode, systemTables } from '@cal/core';
import type { Index } from './index.ts';

/** More than this helps nobody; the rest comes when more is typed. */
const MOST = 500;
const KINDS: Record<string, CompletionItemKind> = {
  variable: CompletionItemKind.Variable, field: CompletionItemKind.Field, function: CompletionItemKind.Function, 'platform function': CompletionItemKind.Method,
  option: CompletionItemKind.EnumMember, column: CompletionItemKind.Field, control: CompletionItemKind.Property, word: CompletionItemKind.Keyword,
};
const LOCAL = { local: 'local', parameter: 'parameter', 'return value': 'return value', global: 'global', 'data item': 'data item', element: 'element', system: 'platform' };

/** Where a name comes from, in a few words (F-CMP-3). */
function origin({ meaning: m, reason }: Bound): string {
  const through = reason === 'with' ? ' (WITH)' : '';
  switch (m.is) {
    case 'variable': return LOCAL[m.variable.scope];
    case 'field': return m.table.name + through;
    case 'function': return m.object.name + through;
    case 'platform function': return `platform${through}`;
    case 'option': return `${m.ordinal}`;
    case 'column': return m.object?.name ?? 'column';
    case 'control': return 'control';
    default: return '';
  }
}
/** What follows the name in the list. */
function detail({ meaning: m, type }: Bound): string | undefined {
  switch (m.is) {
    case 'variable': return m.variable.constant ? ' : TextConst' : ` : ${m.variable.written ?? type.kind}`;
    case 'field': return ` : ${m.field.type.trim()}`;
    case 'function': return `(${m.function.parameters.map(p => p.name).join(';')})`;
    default: return undefined;
  }
}
/** Are the letters all there, in this order? The editor draws the same line, and drops the rest. */
function holds(name: string, typed: string): boolean {
  let at = 0;
  for (const c of typed) { if (c === ' ') continue; at = name.indexOf(c, at) + 1; if (!at) return false; }
  return true;
}
const rank = (name: string, typed: string) => { const at = name.indexOf(typed); return at === 0 ? 0 : at > 0 ? 1 : 2; };

/** One line of the list, and what is behind it. */
export interface Entry { name: string; bound?: Bound; object?: ObjectDeclaration }
export function entries(c: Completion, index: Index): { list: Entry[]; more: boolean } {
  const typed = fold(c.typed);
  let all: Entry[] = c.names.map(({ name, ...bound }) => ({ name, bound }));
  if (c.objects) {
    const seen = new Set<string>(), add = (o: ObjectDeclaration) => { const key = fold(o.name); if (o.type === c.objects && o.name && !seen.has(key)) { seen.add(key); all.push({ name: o.name, object: o }); } };
    for (const { object } of index.all()) add(object);
    if (c.objects === 'Table') for (const o of systemTables()) add(o);
  }
  all.push(...c.words.map(name => ({ name })));
  if (all.length <= MOST) return { list: all, more: false };
  // Chosen before the list is cut: the wanted one may be the last of thousands.
  all = all.filter(e => holds(fold(e.name), typed)).map((e, i) => ({ e, i, r: rank(fold(e.name), typed) })).sort((a, b) => a.r - b.r || a.i - b.i).map(x => x.e);
  return { list: all.slice(0, MOST), more: true };
}

export function item({ name, bound, object }: Entry, n: number, c: Completion, range: Range, data: unknown): CompletionItem {
  const written = bound || object ? inCode(name.trim() ? name.trim() : name) : name, label = name.trim() ? name : '" "';
  const gone = bound?.meaning.is === 'field' && bound.meaning.field.obsolete;
  return {
    label, kind: object ? CompletionItemKind.Module : bound ? KINDS[bound.meaning.is] : CompletionItemKind.Keyword, data,
    labelDetails: { detail: bound && detail(bound), description: object ? `${object.type} ${object.id}` : bound && origin(bound) },
    // The editor compares with what is typed, and that begins with the quote.
    filterText: c.quoted ? `"${name}"` : name, sortText: String(n).padStart(5, '0'),
    textEdit: { range, newText: c.quoted && !written.startsWith('"') ? `"${written}"` : written },
    ...(gone && { tags: [CompletionItemTag.Deprecated] }),
  };
}
/** An entry as a name in the text, for the words of a hover. */
export function asBinding({ bound, object }: Entry): Binding | undefined {
  if (object) return { meaning: { is: 'object', type: object.type, object, name: object.name, id: object.id }, reason: 'member', type: { kind: '' }, start: 0, end: 0 };
  return bound && { ...bound, start: 0, end: 0 };
}
