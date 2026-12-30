import type { CalDocument } from '../../document/document.ts';
import type { CodeProblem } from './code-problem.ts';

type SyntaxProblem = ReturnType<CalDocument['problems']>[number];

/** The errors of syntax, each with a place that can be shown. */
export const syntaxProblems = (doc: CalDocument): CodeProblem[] =>
  doc.problems().map((problem) => withPlace(doc.text, problem));

/** Where something is missing there is nothing to underline, so the character before it is marked. */
function withPlace(text: string, { code, start, width, detail = '' }: SyntaxProblem): CodeProblem {
  const details = [detail];
  if (width > 0) {
    return { code, start, end: Math.min(start + width, text.length), details };
  }
  const followsText = start > 0 && !/\s/.test(text[start - 1]);
  return followsText
    ? { code, start: start - 1, end: start, details }
    : { code, start, end: Math.min(start + 1, text.length), details };
}
