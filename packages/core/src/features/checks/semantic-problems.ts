import type { Binding } from '../../meaning/binding/binding.ts';
import { formsOf, passedTo, takes, unproven } from '../../meaning/binding/call-forms.ts';
import type { Meanings } from '../../meaning/meanings.ts';

/** What C/SIDE rejects although the syntax is right (chapter 10). */
export type SemanticProblemCode = 'unknown-name' | 'duplicate-name' | 'too-few-arguments' | 'too-many-arguments';

export interface SemanticProblem {
  code: SemanticProblemCode;
  start: number;
  end: number;
}

export function* semanticProblems(meanings: Meanings): Generator<SemanticProblem> {
  for (const { declared, code } of meanings.pieces()) {
    for (const { repeats, start, end } of declared) {
      if (repeats) {
        yield { code: 'duplicate-name', start, end };
      }
    }
    for (const binding of code) {
      const problem = problemInCode(binding);
      if (problem) {
        yield { code: problem, start: binding.start, end: binding.end };
      }
    }
  }
}

/** Only what is certain (SEM-100). */
export function problemInCode(binding: Binding): SemanticProblemCode | undefined {
  return binding.meaning.is === 'no member' ? 'unknown-name' : argumentProblem(binding);
}

/** SEM-008 */
function argumentProblem(binding: Binding): SemanticProblemCode | undefined {
  const { meaning, writes, unsure, mayDiffer } = binding;
  const isPlatformValue = writes && meaning.is === 'platform function'; // `Message.MESSAGE := 'text'` (EXP-025)
  const given = passedTo(binding);
  const forms = formsOf(meaning);
  const isUncertain = unsure || mayDiffer || unproven(binding);
  if (!forms.length || isPlatformValue || isUncertain || takes(meaning, given)) {
    return undefined;
  }
  return forms.every(({ most }) => given > most) ? 'too-many-arguments' : 'too-few-arguments';
}
