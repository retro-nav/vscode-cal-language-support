import type { CalDocument } from '../../document/document.ts';
import { entriesIn } from '../../document/entries.ts';
import type { CodeWithNames, Meanings, Piece } from '../../meaning/meanings.ts';
import type { ExpressionTypes } from '../../meaning/typing/expression-types.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import type { CodeProblem } from '../checks/code-problem.ts';
import { type Routines, attributesOf } from '../checks/routines.ts';
import { callProblems } from './checks/call-problems.ts';
import { complexFunctions } from './checks/complexity.ts';
import { missingTranslations } from './checks/missing-translations.ts';
import { recordHints } from './checks/record-hints.ts';
import { styleHints } from './checks/style-hints.ts';
import { textsTooLong } from './checks/text-lengths.ts';
import { optionCaptionProblems, placeholderProblems } from './checks/translation-problems.ts';
import { variableHints } from './checks/variable-hints.ts';
import { transactionProblems, writesWhenTrying } from './checks/write-transactions.ts';
import type { RuleCode } from './code-rules.ts';

/** What the checks of the code rules need, all of which are called in this file. */
export interface CodeSurroundings {
  doc: CalDocument;
  meanings: Meanings;
  routines: Routines;
  /** Of a function that is still easy to follow; undefined when nobody asks. */
  mostPoints?: number;
}

/** Of texts that stand outside of statements, as far as they can be judged without knowing any name. */
export function* textsByRules(
  doc: CalDocument,
  languages: readonly string[],
): Generator<Iterable<CodeProblem<RuleCode>>> {
  for (const { entry, isField } of entriesIn(doc, { node: doc.root, start: 0 })) {
    yield optionCaptionProblems(doc, entry, isField);
  }
  yield* missingTranslations(doc, languages);
}

/** What names mean, as they are declared. */
export function* namesByRules(
  doc: CalDocument,
  piece: Piece,
  typesOf: (code: CodeWithNames) => ExpressionTypes,
): Generator<CodeProblem<RuleCode>> {
  for (const { meaning } of piece.declared) {
    if (meaning.is === 'variable' && meaning.variable.constant) {
      yield* placeholderProblems(doc, meaning.variable.constant);
    }
  }
  yield* variableHints(piece, typesOf);
}

/** The code of one function, trigger or expression. */
export function* codeByRules(
  code: CodeWithNames,
  types: ExpressionTypes,
  surroundings: CodeSurroundings,
): Generator<CodeProblem<RuleCode>> {
  const { place } = code;
  const { meanings } = surroundings;
  yield* callProblems(place, types, meanings);
  yield* textsTooLong(place, types, meanings);
  yield* transactionProblems(code, types, meanings);
  yield* writesInTryFunction(code, types, surroundings);
  yield* recordHints(code, types);
  yield* styleHints(place, types);
  yield* complexityProblems(code, types, surroundings);
}

function* complexityProblems(
  code: CodeWithNames,
  types: ExpressionTypes,
  { doc, routines, mostPoints }: CodeSurroundings,
): Generator<CodeProblem<RuleCode>> {
  const routine =
    mostPoints && code.place.node.kind === SyntaxKind.Block ? routines.around(code.place.start) : undefined;
  if (routine && mostPoints) {
    yield* complexFunctions(doc, { routine, code, types, limit: mostPoints });
  }
}

function* writesInTryFunction(
  { place }: CodeWithNames,
  types: ExpressionTypes,
  { doc, routines, meanings }: CodeSurroundings,
): Generator<CodeProblem<RuleCode>> {
  const routine = routines.around(place.start);
  if (routine && attributesOf(doc, routine.place).includes('tryfunction')) {
    yield* writesWhenTrying(place, types, meanings);
  }
}
