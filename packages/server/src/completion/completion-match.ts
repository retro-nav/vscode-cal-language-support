import { type ObjectDeclaration, foldCase, systemTables } from '@cal/core';
import type { Entry, EntryList } from './completion-entry.ts';
import type { Index } from '../workspace/index.ts';

/** More than this helps nobody; the rest comes when more is typed. */
export const MAX_ENTRIES = 500;
/** Letters that must be typed before objects without a variable are offered: with fewer there would be hundreds. */
export const MIN_LETTERS = 2;
/** Objects that a variable can have as its type. */
export const VARIABLE_OBJECTS = new Set(['Table', 'Codeunit', 'Page', 'Report', 'XMLport', 'Query']);

/** How well a name fits what is typed: the smaller the better. */
export const RANK = { begins: 0, contains: 1, other: 2 } as const;
export function rankOf(name: string, typed: string): number {
  const at = name.indexOf(typed);
  if (at === 0) {
    return RANK.begins;
  }
  return at > 0 ? RANK.contains : RANK.other;
}

/** Are the letters all there, in this order? The editor draws the same line, and drops the rest. */
export function holdsLetters(name: string, typed: string): boolean {
  let from = 0;
  for (const letter of typed) {
    if (letter === ' ') {
      continue;
    }
    const at = name.indexOf(letter, from);
    if (at < 0) {
      return false;
    }
    from = at + 1;
  }
  return true;
}

/** Chosen before the list is cut: the wanted one may be the last of thousands. */
export function cutToBest(entries: Entry[], typed: string): EntryList {
  if (entries.length <= MAX_ENTRIES) {
    return { list: entries, more: false };
  }
  const best = entries
    .map((entry) => ({ entry, text: foldCase(entry.filter ?? entry.name) }))
    .filter(({ text }) => holdsLetters(text, typed))
    .map(({ entry, text }) => ({ entry, rank: rankOf(text, typed) }))
    .sort((a, b) => a.rank - b.rank);
  return { list: best.slice(0, MAX_ENTRIES).map(({ entry }) => entry), more: true };
}

export function* knownObjects(index: Index): Generator<ObjectDeclaration> {
  for (const { object } of index.all()) {
    yield object;
  }
  yield* systemTables();
}
