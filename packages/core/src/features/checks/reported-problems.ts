import type { CalDocument, Placed } from '../../document/document.ts';
import { covers, endOf } from '../../document/place-queries.ts';
import type { Meanings, Piece } from '../../meaning/meanings.ts';
import { ExpressionTypes } from '../../meaning/typing/expression-types.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import type { CodeProblem } from './code-problem.ts';
import { routineProblems } from './routine-problems.ts';
import { type Routine, Routines, withNext } from './routines.ts';
import { nameProblems } from './semantic-problems.ts';
import { silencingsIn } from './silencing.ts';
import { typeProblems } from './type-problems.ts';
import { unreachableCode } from './unreachable-code.ts';
import { unusedNames } from './unused-names.ts';

interface ReportedProblem {
  rule: string;
  message: string;
  /** An error, unless it says otherwise: C/SIDE accepts these. */
  look?: 'warning' | 'faded';
}

/** What is shown to users beside the errors of syntax. What other checks find is only measured, until it is proven that C/SIDE rejects it (OQ-15). */
export const reportedProblems = {
  'unknown-name': { rule: 'SEM-003', message: "There is no '{0}' that can be used here." },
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
  'unused-variable': { rule: 'SEM-090', message: "The variable '{0}' is never used.", look: 'faded' },
  'unused-parameter': {
    rule: 'SEM-091',
    message: "The parameter '{0}' is never used in this function.",
    look: 'faded',
  },
  'unreachable-code': { rule: 'SEM-092', message: 'This code never runs.', look: 'faded' },
  'incomplete-silencing': {
    rule: 'FMT-061',
    message: 'To silence a problem here, write its code and the reason: // cal-off unknown-name: why',
    look: 'warning',
  },
  'cannot-be-silenced': { rule: 'FMT-061', message: "A comment cannot silence '{0}'.", look: 'warning' },
} satisfies Record<string, ReportedProblem>;

export type ReportedProblemCode = keyof typeof reportedProblems;

const isReported = (problem: CodeProblem): problem is CodeProblem<ReportedProblemCode> => isKnownCode(problem.code);

/** Everything to show beside the errors of syntax, piece by piece: between two pieces the caller may do something else, or stop. */
export function* problemsToReport(doc: CalDocument, meanings: Meanings): Generator<CodeProblem<ReportedProblemCode>[]> {
  const syntaxErrors = doc.problems().map(({ start }) => start);
  const routines = new Routines(doc);
  /** Without those that are only measured, those that a comment silences, and those that a syntax error may have caused. */
  const reported = (problems: Iterable<CodeProblem>) =>
    [...problems].filter(isReported).filter((problem) => {
      const routine = routines.around(problem.start);
      if (!routine) {
        return true;
      }
      const [from, to] = UNUSED.has(problem.code)
        ? [routine.place.start, routine.next]
        : statementAround(routine, problem);
      const isDoubtful = syntaxErrors.some((at) => at >= from && at <= to);
      return !isDoubtful && !silencedCodes(doc, routine.place).has(problem.code);
    });
  for (const routine of routines.all) {
    yield [...reported(routineProblems(doc, routine)), ...silencingProblems(doc, routine.place)];
  }
  for (const piece of meanings.pieces()) {
    yield reported(meaningProblems(doc, piece, routines));
  }
}

/** Whether something is used depends on the whole function, and on what is left of it behind an `END` too many. */
const UNUSED = new Set<string>(['unused-variable', 'unused-parameter']);

function* meaningProblems(doc: CalDocument, piece: Piece, routines: Routines): Generator<CodeProblem> {
  for (const { start, end, code, details = [] } of nameProblems(piece)) {
    yield { code, start, end, details: [doc.text.slice(start, end), ...details] };
  }
  for (const { code, start, end } of unusedNames(doc, piece, routines)) {
    yield { code, start, end, details: [doc.text.slice(start, end)] };
  }
  for (const { place, names } of piece.code) {
    const known = new ExpressionTypes(doc.text, names);
    yield* unreachableCode(place, known);
    for (const { start, end, code, types } of typeProblems(place, known)) {
      yield { code, start, end, details: [doc.text.slice(start, end), ...types.map(({ kind }) => kind)] };
    }
  }
}

/**
 * From the innermost statement around a problem to what follows it; nothing outside of statements. What the parser could not read of a
 * statement stands behind it, so an error there counts as well: one mistake gives one error (F-DIA-1).
 */
function statementAround({ place, next }: Routine, { start }: CodeProblem): [from: number, to: number] {
  let found: [number, number] = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
  let inner: { place: Placed; next: number } | undefined = { place, next };
  while (inner) {
    const { kind } = inner.place.node;
    if (kind > SyntaxKind.Block && kind <= SyntaxKind.Call && kind !== SyntaxKind.CaseLine) {
      found = [inner.place.start, inner.next];
    }
    inner = withNext(inner.place, inner.next).find((child) => covers(child.place, start));
  }
  return found;
}

function silencedCodes(doc: CalDocument, routine: Placed): Set<string> {
  const silencings = [...silencingsIn(doc, routine)];
  return new Set(silencings.filter(({ hasReason }) => hasReason).flatMap(({ codes }) => codes));
}

function* silencingProblems(doc: CalDocument, routine: Placed): Generator<CodeProblem<ReportedProblemCode>> {
  for (const { place, codes, hasReason } of silencingsIn(doc, routine)) {
    const { start } = place;
    const end = endOf(place);
    const unknown = codes.filter((code) => !canBeSilenced(code));
    if (unknown.length) {
      yield { code: 'cannot-be-silenced', start, end, details: [unknown.join(', ')] };
    } else if (!hasReason || !codes.length) {
      yield { code: 'incomplete-silencing', start, end };
    }
  }
}

/** What C/SIDE accepts, and what is no mistake either: it only has no effect. */
export const isFaded = (code: string): boolean => {
  const problem: ReportedProblem | undefined = isKnownCode(code) ? reportedProblems[code] : undefined;
  return problem?.look === 'faded';
};

const SILENCINGS = new Set(['incomplete-silencing', 'cannot-be-silenced']);
const canBeSilenced = (code: string) => isKnownCode(code) && !SILENCINGS.has(code);
const isKnownCode = (code: string): code is ReportedProblemCode => Object.hasOwn(reportedProblems, code);
