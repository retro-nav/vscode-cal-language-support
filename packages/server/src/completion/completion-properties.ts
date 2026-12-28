import { CompletionItemKind } from 'vscode-languageserver/node';
import {
  type CalDocument,
  type ObjectDeclaration,
  type PropertyAt,
  UNKNOWN,
  type ValueOffer,
  columnOf,
  foldCase,
  propertyNames,
  unquoted,
} from '@cal/core';
import type { Entry, EntryList } from './completion-entry.ts';
import { cutToBest, knownObjects } from './completion-match.ts';
import type { Index } from '../workspace/index.ts';

type ObjectOffer = NonNullable<ValueOffer['objects']>;

/** Properties and triggers that this element can still get (F-CMP-5, F-CMP-7). */
export function propertyEntries(doc: CalDocument, at: PropertyAt): Entry[] {
  const { properties, triggers } = propertyNames(at);
  const hasValue = doc.text[at.end] === '=';
  const found = properties.map(
    (property): Entry => ({
      name: property.name,
      insert: hasValue ? property.name : `${property.name}=`,
      kind: CompletionItemKind.Property,
      next: !hasValue,
      property,
      element: at.element,
    }),
  );
  if (hasValue) {
    return found;
  }
  const column = columnOf(doc, at.start);
  return [...found, ...triggers.map(({ name }) => triggerEntry(name, column))];
}

/** Its END stands under its BEGIN, whatever stands before the name on this line. */
function triggerEntry(name: string, column: number): Entry {
  const indent = ' '.repeat(column + name.length + 1);
  return {
    name,
    insert: `${name}=BEGIN\n${indent}  $0\n${indent}END;\n`,
    snippet: true,
    kind: CompletionItemKind.Event,
    description: 'trigger',
  };
}

/** What can stand in the value of a property (F-CMP-5). `spaced`: C/SIDE writes a blank between WHERE and its parenthesis here. */
export function valueEntries(doc: CalDocument, offer: ValueOffer, spaced: boolean, index: Index): EntryList {
  const isFollowedByEquals = doc.text[offer.end] === '=';
  const objects = offer.objects ? objectEntries(offer.objects, index, isFollowedByEquals) : [];
  const all = [...literalEntries(offer), ...fieldEntries(offer.fields), ...recordEntries(offer), ...objects];
  const isQuoted = doc.text[offer.start] === '"';
  const named = isQuoted ? all.map((entry) => ({ ...entry, filter: `"${entry.filter ?? entry.name}` })) : all;
  const typed = foldCase(unquoted(offer.typed).replace(/^"/, '').trim());
  const { list, more } = cutToBest(named, typed);
  return { list: [...list, ...wordEntries(doc, offer, spaced)], more };
}

const literalEntries = ({ values }: ValueOffer): Entry[] =>
  values.map((name) => ({ name, insert: name, kind: CompletionItemKind.EnumMember }));

const recordEntries = ({ records = [] }: ValueOffer): Entry[] =>
  records.map((name) => ({ name, insert: name, kind: CompletionItemKind.Variable }));

/** Names of fields stand here without quotes, whatever they hold (PRP-002). */
const fieldEntries = (table: ObjectDeclaration | undefined): Entry[] =>
  table?.fields.map((field) => ({
    name: field.name,
    insert: field.name,
    bound: { meaning: { is: 'field', table, field }, reason: 'member', type: UNKNOWN },
  })) ?? [];

function objectEntries({ types, as }: ObjectOffer, index: Index, isFollowedByEquals: boolean): Entry[] {
  const found = new Map<string, Entry>();
  for (const object of knownObjects(index)) {
    const { type, id, name } = object;
    const key = `${type} ${id}`;
    if (!types.includes(type) || !name || found.has(key)) {
      continue;
    }
    const reference = objectReference(object, as);
    const insert = as === 'permission' && !isFollowedByEquals ? `${reference}=` : reference;
    found.set(key, { name, object, insert, filter: `${name} ${id} ${as === 'name' ? '' : insert}` });
  }
  return [...found.values()];
}

function objectReference({ type, id, name }: ObjectDeclaration, as: ObjectOffer['as']): string {
  switch (as) {
    case 'number':
      return `${id}`;
    case 'joined':
      return `${type}${id}`;
    case 'spaced':
      return `${type} ${id}`;
    case 'permission':
      return `TableData ${id}`;
    case 'name':
      return /^\w+$/.test(name) ? name : `"${name}"`;
  }
}

function wordEntries(doc: CalDocument, { words, wordStart, wordEnd }: ValueOffer, spaced: boolean): Entry[] {
  const at = { start: wordStart, end: wordEnd };
  const hasParenthesis = /^\s*\(/.test(doc.text.slice(wordEnd, wordEnd + 20));
  return words.map((name): Entry => {
    if (hasParenthesis || name === 'ELSE') {
      return { name, at };
    }
    const insert = name === 'IF' ? 'IF ($1) $0' : `${name}${spaced && name === 'WHERE' ? ' ' : ''}($0)`;
    return { name, at, insert, snippet: true, kind: CompletionItemKind.Keyword };
  });
}
