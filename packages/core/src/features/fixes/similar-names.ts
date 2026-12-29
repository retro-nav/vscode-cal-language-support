import { unquoted } from '../../declarations/names.ts';
import type { CalDocument } from '../../document/document.ts';
import type { Workspace } from '../../meaning/binding/binding.ts';
import { isFunction, passedTo, takes } from '../../meaning/binding/call-forms.ts';
import type { Meanings } from '../../meaning/meanings.ts';
import { foldCase } from '../../platform/platform.ts';
import type { TextRange } from '../../text/text-range.ts';
import { asWrittenInCode } from '../completion/code-names.ts';
import { completion } from '../completion/completion.ts';
import type { QuickFix } from './quick-fix.ts';

/** In a shorter name every letter counts. */
const SHORTEST = 3;
const LETTERS_PER_MISTAKE = 4;
const MOST_MISTAKES = 2;
const MOST_FIXES = 3;

/** Names that can stand in the place of one that does not exist, and are written nearly like it. */
export function similarNames(
  doc: CalDocument,
  meanings: Meanings,
  workspace: Workspace,
  { start, end }: TextRange,
): QuickFix[] {
  const wrong = foldCase(unquoted(doc.text.slice(start, end)));
  const binding = meanings.at(start);
  if (wrong.length < SHORTEST || !binding) {
    return [];
  }
  const most = Math.min(MOST_MISTAKES, Math.ceil(wrong.length / LETTERS_PER_MISTAKE));
  const given = passedTo(binding);
  const found = (completion(doc, meanings, workspace, start)?.names ?? [])
    .filter(({ meaning }) => (isFunction(meaning) ? takes(meaning, given) : binding.arguments === undefined))
    .map(({ name }) => ({ name, mistakes: mistakesBetween(wrong, foldCase(name), most) }))
    .filter(({ mistakes }) => mistakes <= most)
    .sort((a, b) => a.mistakes - b.mistakes || (a.name < b.name ? -1 : 1));
  return found.slice(0, MOST_FIXES).map(({ name }) => {
    const text = asWrittenInCode(name);
    return { title: `Change to ${text}`, edits: [{ start, end, text }] };
  });
}

/** How many letters are missing, too many, wrong, or changed places with the next one. More than `most` is not counted. */
function mistakesBetween(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) {
    return most + 1;
  }
  let beforeLast: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const isSwapped = i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1];
      row.push(
        Math.min(
          last[j] + 1,
          row[j - 1] + 1,
          last[j - 1] + Number(a[i - 1] !== b[j - 1]),
          isSwapped ? beforeLast[j - 2] + 1 : Number.POSITIVE_INFINITY,
        ),
      );
    }
    beforeLast = last;
    last = row;
  }
  return last[b.length];
}
