import type { Binding } from '../../meaning/binding/binding.ts';
import { type ArgumentCount, formsOf, passedTo, takes, unproven } from '../../meaning/binding/call-forms.ts';
import type { Meanings, Piece } from '../../meaning/meanings.ts';
import { sizesOfArray } from '../../platform/types.ts';
import type { CodeProblem } from './code-problem.ts';

/** What C/SIDE rejects although the syntax is right (chapter 10). */
export type SemanticProblemCode =
  | 'unknown-name'
  | 'duplicate-name'
  | 'duplicate-function'
  | 'too-few-arguments'
  | 'too-many-arguments'
  | 'function-not-assignable'
  | 'array-too-large';

const MOST_DIMENSIONS = 10;
const MOST_ELEMENTS = 1_000_000;

export function* semanticProblems(meanings: Meanings): Generator<CodeProblem<SemanticProblemCode>> {
  for (const piece of meanings.pieces()) {
    yield* nameProblems(piece);
  }
}

/** Problems of the names in one piece. */
export function* nameProblems({ declared, code }: Piece): Generator<CodeProblem<SemanticProblemCode>> {
  for (const { repeats, meaning, start, end } of declared) {
    if (repeats) {
      yield { code: meaning.is === 'function' ? 'duplicate-function' : 'duplicate-name', start, end };
    }
    if (meaning.is === 'variable' && isTooLarge(meaning.variable.written)) {
      yield { code: 'array-too-large', start, end };
    }
  }
  for (const binding of code.flatMap(({ names }) => names)) {
    const problem = problemInCode(binding);
    if (problem) {
      yield { code: problem, start: binding.start, end: binding.end, details: argumentDetails(binding) };
    }
  }
}

/** SEM-015 */
function isTooLarge(written = ''): boolean {
  const sizes = sizesOfArray(written);
  return sizes.length > MOST_DIMENSIONS || sizes.reduce((product, size) => product * size, 1) > MOST_ELEMENTS;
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
  if (writes) {
    return 'function-not-assignable'; // EXP-026 does not say what C/SIDE does with other numbers of parameters
  }
  return forms.every(({ most }) => given > most) ? 'too-many-arguments' : 'too-few-arguments';
}

/** How many arguments the function takes, and how many it gets. */
function argumentDetails(binding: Binding): string[] {
  const allowed = [...new Set(formsOf(binding.meaning).map(countInWords))];
  return [allowed.join(' or '), `${passedTo(binding)}`];
}

function countInWords({ least, most }: ArgumentCount): string {
  if (least === most) {
    return `${most}`;
  }
  return most === Number.POSITIVE_INFINITY ? `at least ${least}` : `${least} to ${most}`;
}
