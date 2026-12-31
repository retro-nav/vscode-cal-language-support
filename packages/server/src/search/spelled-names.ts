import type { Lines, TextRange } from '@cal/core';
import type { Use, UsesInFile } from '@cal/workspace';

/** A place that spells a name, and what the name means there. */
export interface SpelledName extends Use {
  word: string;
  means: string;
}

export const spelledNamesIn = ({ uses }: UsesInFile): SpelledName[] =>
  uses.map((use) => ({ ...use, word: use.word ?? '', means: use.means ?? '' }));

export function textRangeOf({ line, character, length }: SpelledName, lines: Lines): TextRange {
  const start = lines.start(line) + character;
  return { start, end: start + length };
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
