import { type ObjectDeclaration, type TypeAt, VARIABLE_TYPES, foldCase, typeWord } from '@cal/core';
import type { Entry, EntryList } from './completion-entry.ts';
import {
  MAX_ENTRIES,
  MIN_LETTERS,
  RANK,
  VARIABLE_OBJECTS,
  holdsLetters,
  knownObjects,
  rankOf,
} from './completion-match.ts';
import type { Index } from '../workspace/index.ts';

/** Words behind which something else must follow, an object or a type. */
const INCOMPLETE = new Set([
  'Record',
  'Codeunit',
  'Page',
  'Report',
  'XMLport',
  'Query',
  'TestPage',
  'TestRequestPage',
  'TEMPORARY',
]);

/** Types, and objects by their name, which are written as numbers (F-CMP-6). */
export function typeEntries(at: TypeAt, index: Index): EntryList {
  const list = at.objects ? [] : VARIABLE_TYPES.map(typeEntry);
  if (at.objects || at.typed.length >= MIN_LETTERS) {
    list.push(...objectEntries(at, index));
  }
  return { list, more: true };
}

function typeEntry(name: string): Entry {
  switch (name) {
    case 'ARRAY':
      return { name, insert: 'ARRAY [${1:10}] OF ', snippet: true };
    case 'TextConst':
      return { name, insert: "TextConst 'ENU=$1'", snippet: true };
    default:
      return INCOMPLETE.has(name) ? { name, insert: `${name} `, next: true } : { name, insert: name };
  }
}

function objectEntries(at: TypeAt, index: Index): Entry[] {
  const typed = foldCase(at.typed.replace(/^"/, ''));
  const found: { object: ObjectDeclaration; rank: number }[] = [];
  const seen = new Set<string>();
  for (const object of knownObjects(index)) {
    const isWanted = at.objects ? object.type === at.objects : VARIABLE_OBJECTS.has(object.type);
    const rank = isWanted ? objectRank(object, typed) : undefined;
    const key = `${object.type} ${object.id}`;
    if (rank !== undefined && !seen.has(key)) {
      seen.add(key);
      found.push({ object, rank });
    }
  }
  const byLength = (a: ObjectDeclaration, b: ObjectDeclaration) => (typed ? a.name.length - b.name.length : 0);
  return found
    .sort((a, b) => a.rank - b.rank || byLength(a.object, b.object) || a.object.id - b.object.id)
    .slice(0, MAX_ENTRIES)
    .map(({ object }) => objectEntry(object, at, isNumber(typed)));
}

const isNumber = (typed: string) => /^\d+$/.test(typed);

function objectRank({ id, name }: ObjectDeclaration, typed: string): number | undefined {
  if (isNumber(typed)) {
    return `${id}`.startsWith(typed) ? RANK.begins : undefined;
  }
  const folded = foldCase(name);
  return holdsLetters(folded, typed) ? rankOf(folded, typed) : undefined;
}

function objectEntry(object: ObjectDeclaration, at: TypeAt, byNumber: boolean): Entry {
  const { name, id } = object;
  return {
    name,
    object,
    insert: at.objects ? `${id}` : `${typeWord(object)} ${id}`,
    filter: `${at.typed.startsWith('"') ? '"' : ''}${byNumber ? `${id} ` : ''}${name}`,
  };
}
