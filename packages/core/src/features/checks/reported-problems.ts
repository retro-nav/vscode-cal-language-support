import type { CalDocument, Placed } from '../../document/document.ts';
import { pathTo } from '../../document/place-queries.ts';
import type { Meanings, Piece } from '../../meaning/meanings.ts';
import { ExpressionTypes } from '../../meaning/typing/expression-types.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import type { CodeProblem } from './code-problem.ts';
import { ROUTINES, routineProblems, routinesIn } from './routine-problems.ts';
import { nameProblems } from './semantic-problems.ts';
import { silencingsIn } from './silencing.ts';
import { typeProblems } from './type-problems.ts';

interface ReportedProblem {
  rule: string;
  message: string;
  /** C/SIDE accepts it. */
  isWarning?: true;
}

/** What is shown to users beside the errors of syntax. What other checks find is only measured, until it is proven that C/SIDE rejects it (OQ-15). */
export const reportedProblems = {
  'unknown-name': { rule: 'SEM-003', message: "Nothing here has the name '{0}'." },
  'duplicate-name': { rule: 'SEM-004', message: "'{0}' is declared twice in one place." },
  'too-few-arguments': { rule: 'SEM-008', message: "Too few arguments: '{0}' takes {1}, and here: {2}." },
  'too-many-arguments': { rule: 'SEM-008', message: "Too many arguments: '{0}' takes {1}, and here: {2}." },
  'condition-not-boolean': { rule: 'SEM-007', message: "The condition '{0}' is {2}; it has to be TRUE or FALSE." },
  'exit-with-value': {
    rule: 'SEM-010',
    message: 'EXIT cannot give a value here, because no return value is declared.',
  },
  'publisher-with-code': { rule: 'SEM-011', message: 'An event publisher cannot have code, only comments.' },
  'publisher-with-variables': { rule: 'SEM-011', message: 'An event publisher cannot have local variables.' },
  'publisher-with-return-value': { rule: 'SEM-011', message: 'An event publisher cannot have a return value.' },
  'try-function-with-return-value': {
    rule: 'SEM-013',
    message: 'A TryFunction cannot declare a return value: it always returns whether it succeeded.',
  },
  'case-on-record': { rule: 'SEM-014', message: "CASE cannot compare the record '{0}'; name one of its fields." },
  'array-too-large': { rule: 'SEM-015', message: 'An array has at most 10 dimensions and 1,000,000 elements.' },
  'subscriber-with-return-value': { rule: 'SEM-017', message: 'An event subscriber cannot have a return value.' },
  'silences-nothing': {
    rule: 'FMT-061',
    message: 'This comment silences nothing. Write the code of a problem and a reason: // cal-off unknown-name: why',
    isWarning: true,
  },
} satisfies Record<string, ReportedProblem>;

export type ReportedProblemCode = keyof typeof reportedProblems;

const isReported = (problem: CodeProblem): problem is CodeProblem<ReportedProblemCode> =>
  Object.hasOwn(reportedProblems, problem.code);

/** Everything to show beside the errors of syntax, piece by piece: between two pieces the caller may do something else, or stop. */
export function* problemsToReport(doc: CalDocument, meanings: Meanings): Generator<CodeProblem<ReportedProblemCode>[]> {
  for (const { place } of meanings.parts(0, doc.text.length)) {
    for (const routine of routinesIn(place)) {
      yield [...loudOnes(doc, routineProblems(doc, routine)), ...uselessSilencings(doc, routine.place)];
    }
  }
  for (const piece of meanings.pieces()) {
    yield loudOnes(doc, meaningProblems(doc, piece));
  }
}

function* meaningProblems(doc: CalDocument, piece: Piece): Generator<CodeProblem> {
  for (const { start, end, code, details = [] } of nameProblems(piece)) {
    yield { code, start, end, details: [doc.text.slice(start, end), ...details] };
  }
  for (const { place, names } of piece.code) {
    for (const { start, end, code, types } of typeProblems(place, new ExpressionTypes(doc.text, names))) {
      yield { code, start, end, details: [doc.text.slice(start, end), ...types.map(({ kind }) => kind)] };
    }
  }
}

/** Without those that are only measured, those that a comment silences, and those that a syntax error may have caused. */
function loudOnes(doc: CalDocument, problems: Iterable<CodeProblem>): CodeProblem<ReportedProblemCode>[] {
  return [...problems].filter(isReported).filter((problem) => {
    const path = pathTo(doc, problem.start + 1);
    return !isInBrokenStatement(path) && !silencedCodes(doc, path).has(problem.code);
  });
}

/** One mistake gives one error (F-DIA-1). */
function isInBrokenStatement(path: Placed[]): boolean {
  const statement = path.findLast(
    ({ node }) => node.kind > SyntaxKind.Block && node.kind <= SyntaxKind.Call && node.kind !== SyntaxKind.CaseLine,
  );
  return statement?.node.hasProblem === true;
}

function silencedCodes(doc: CalDocument, path: Placed[]): Set<string> {
  const routine = path.find(({ node }) => ROUTINES.has(node.kind));
  const silencings = routine ? [...silencingsIn(doc, routine)] : [];
  return new Set(silencings.filter(({ hasReason }) => hasReason).flatMap(({ codes }) => codes));
}

function uselessSilencings(doc: CalDocument, routine: Placed): CodeProblem<ReportedProblemCode>[] {
  return [...silencingsIn(doc, routine)]
    .filter(({ codes, hasReason }) => !hasReason || !codes.length || codes.some((code) => !canBeSilenced(code)))
    .map(({ place }) => ({ code: 'silences-nothing', start: place.start, end: place.start + place.node.width }));
}

const canBeSilenced = (code: string) => Object.hasOwn(reportedProblems, code) && code !== 'silences-nothing';
