import type { CalDocument, Placed } from '../../document/document.ts';
import { endOf } from '../../document/place-queries.ts';
import type { Meanings, Piece } from '../../meaning/meanings.ts';
import { ExpressionTypes } from '../../meaning/typing/expression-types.ts';
import { callProblems } from './call-problems.ts';
import type { CodeProblem } from './code-problem.ts';
import { RuleJudge, type RuleSettings } from '../rules/rule-judge.ts';
import { obsoleteNames } from './obsolete-names.ts';
import {
  type ReportedProblemCode,
  type Severity,
  isNormalInTests,
  isReportedCode,
  isRuleCode,
} from './problem-list.ts';
import { recordHints } from './record-hints.ts';
import { routineProblems } from './routine-problems.ts';
import { Routines } from './routines.ts';
import { ReportFilter } from './report-filter.ts';
import { nameProblems } from './semantic-problems.ts';
import { silencingsIn } from './silencing.ts';
import { TestCode, type TestCodeSigns, testCodeSigns } from './test-code.ts';
import { entriesIn, optionCaptionProblems, placeholderProblems } from './translation-problems.ts';
import { typeProblems } from './type-problems.ts';
import { unreachableCode } from './unreachable-code.ts';
import { unusedNames } from './unused-names.ts';

const isReported = (problem: CodeProblem): problem is CodeProblem<ReportedProblemCode> => isReportedCode(problem.code);

export interface ReportedProblem extends CodeProblem<ReportedProblemCode> {
  /** Of a code rule, as the project decides; of others `lookOf` says it. */
  severity?: Severity;
}

/** What a project says about itself. */
export interface CheckSettings {
  testCode?: TestCodeSigns;
  /** Undefined without a rule file: then no code rule counts (F-RUL-1). */
  rules?: RuleSettings;
}

/** Everything to show beside the errors of syntax, piece by piece: between two pieces the caller may do something else, or stop. */
export function* problemsToReport(
  doc: CalDocument,
  meanings: Meanings,
  { testCode: signs = testCodeSigns(), rules }: CheckSettings = {},
): Generator<ReportedProblem[]> {
  const routines = new Routines(doc);
  const filter = new ReportFilter(doc, routines);
  const testCode = new TestCode(doc, routines, signs);
  const judge = rules && new RuleJudge(doc, rules);
  const isNormalThere = ({ code, start }: CodeProblem) => isNormalInTests(code) && testCode.has(start);
  const judged = (problem: CodeProblem<ReportedProblemCode>): ReportedProblem[] => {
    const { code, start } = problem;
    if (!isRuleCode(code)) {
      return [problem];
    }
    const severity = isNormalThere(problem) ? undefined : judge?.severityOf(code, start);
    return severity ? [{ ...problem, severity }] : [];
  };
  /** Without those that are only measured. */
  const reported = (problems: Iterable<CodeProblem>) =>
    [...problems]
      .filter(isReported)
      .filter((problem) => filter.accepts(problem))
      .flatMap(judged);
  for (const routine of routines.all) {
    yield [...reported(routineProblems(doc, routine)), ...silencingProblems(doc, routine.place)];
  }
  for (const { entry, isField } of entriesIn(doc, { node: doc.root, start: 0 })) {
    yield reported(optionCaptionProblems(doc, entry, isField));
  }
  for (const piece of meanings.pieces()) {
    yield reported(meaningProblems(piece, { doc, meanings, routines }));
  }
}

interface Surroundings {
  doc: CalDocument;
  meanings: Meanings;
  routines: Routines;
}

function* meaningProblems(piece: Piece, { doc, meanings, routines }: Surroundings): Generator<CodeProblem> {
  for (const { start, end, code, details = [] } of nameProblems(piece)) {
    yield { code, start, end, details: [doc.text.slice(start, end), ...details] };
  }
  for (const { code, start, end } of unusedNames(doc, piece, routines)) {
    yield { code, start, end, details: [doc.text.slice(start, end)] };
  }
  for (const { code, start, end, details = [] } of obsoleteNames(piece)) {
    yield { code, start, end, details: [doc.text.slice(start, end), ...details] };
  }
  for (const { meaning } of piece.declared) {
    if (meaning.is === 'variable' && meaning.variable.constant) {
      yield* placeholderProblems(doc, meaning.variable.constant);
    }
  }
  for (const code of piece.code) {
    const { place, names } = code;
    const known = new ExpressionTypes(doc.text, names);
    yield* unreachableCode(place, known);
    yield* callProblems(place, known, meanings);
    yield* recordHints(code, known);
    for (const { start, end, code: problem, types } of typeProblems(place, known)) {
      yield { code: problem, start, end, details: [doc.text.slice(start, end), ...types.map(({ kind }) => kind)] };
    }
  }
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

/** `option-captions-differ` never stands inside a function. */
const NOT_SILENCED = new Set(['incomplete-silencing', 'cannot-be-silenced', 'option-captions-differ']);
const canBeSilenced = (code: string) => isReportedCode(code) && !NOT_SILENCED.has(code);
