import type { Edit, Lines, TextRange } from '@cal/core';
import { REPEATED, UNPROVEN } from './use-flags.ts';
import type { Uses } from './seeker.ts';

type Place = Uses['places'][number];

/** A place that spells a name, and what the name means there. */
export interface SpelledName {
  line: number;
  character: number;
  length: number;
  written: string;
  means: string;
  isRepeated: boolean;
  isUnproven: boolean;
}

export const spelledNamesIn = ({ places }: Uses): SpelledName[] =>
  places
    .toSorted((a, b) => a[0] - b[0] || a[1] - b[1])
    .map(([line, character, length, flags, written = '', , means = '']: Place) => ({
      line,
      character,
      length,
      written,
      means,
      isRepeated: (flags & REPEATED) !== 0,
      isUnproven: (flags & UNPROVEN) !== 0,
    }));

export function rangeOf({ line, character, length }: SpelledName, lines: Lines): TextRange {
  const start = lines.start(line) + character;
  return { start, end: start + length };
}

/** What is declared nowhere but in its own file is known by its place there, and that moves when the text before it changes. */
const OF_ONE_PLACE = /((?:variable|control|column) )(\d+)$/;

/** What a name means, in the words of the text after the edits. */
export function movedMeaning(means: string, edits: readonly Edit[]): string {
  return means.replace(OF_ONE_PLACE, (_, kind: string, place: string) => {
    const at = Number(place);
    const shift = edits
      .filter(({ start }) => start < at)
      .reduce((sum, { start, end, text }) => sum + text.length - (end - start), 0);
    return `${kind}${at + shift}`;
  });
}

/**
 * The first place where a name means something else after a rename than before it. The same places spell the old or the new name in both
 * texts, so they are compared one by one. `renamed` gives what the text before says in the words of the text after.
 */
export function firstDifference(
  before: readonly SpelledName[],
  after: readonly SpelledName[],
  renamed: (means: string) => string,
): SpelledName | undefined {
  if (before.length !== after.length) {
    return before.find((name, i) => name.line !== after[i]?.line) ?? after[before.length];
  }
  // A name that is declared twice explains all other differences.
  return (
    after.find(({ isRepeated }, i) => isRepeated && !before[i].isRepeated) ??
    before.find((name, i) => !isSame(name, after[i], renamed))
  );
}

const isSame = (before: SpelledName, after: SpelledName, renamed: (means: string) => string): boolean =>
  before.line === after.line && renamed(before.means) === after.means && (before.isUnproven || !after.isUnproven);
