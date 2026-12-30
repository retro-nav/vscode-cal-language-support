import type { CalDocument, Placed } from '../../document/document.ts';
import { endOf } from '../../document/place-queries.ts';
import type { Binding } from '../../meaning/binding/binding.ts';
import type { CodeWithNames, Meanings, Piece } from '../../meaning/meanings.ts';
import { ExpressionTypes } from '../../meaning/typing/expression-types.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import { callProblems } from '../rules/checks/call-problems.ts';
import { complexFunctions } from '../rules/checks/complexity.ts';
import type { CodeProblem } from '../checks/code-problem.ts';
import { type CheckSettings, RuleJudge, limitFor } from '../rules/rule-judge.ts';
import { obsoleteNames } from '../checks/obsolete-names.ts';
import { entriesIn } from '../../document/entries.ts';
import { type Severity, isNormalInTests, isRuleCode } from '../rules/code-rules.ts';
import { type ReportedProblemCode, isReportedCode, lookOf } from './problem-list.ts';
import { recordHints } from '../rules/checks/record-hints.ts';
import { attributesOf, routineProblems } from '../checks/routine-problems.ts';
import { Routines } from '../checks/routines.ts';
import { ReportFilter } from './report-filter.ts';
import { nameProblems } from '../checks/semantic-problems.ts';
import { canBeSilenced, silencingsIn } from './silencing.ts';
import { TestCode, testCodeSigns } from '../checks/test-code.ts';
import { missingTranslations } from '../rules/checks/missing-translations.ts';
import { optionCaptionProblems, placeholderProblems } from '../rules/checks/translation-problems.ts';
import { styleHints } from '../rules/checks/style-hints.ts';
import { variableHints } from '../rules/checks/variable-hints.ts';
import { textsTooLong } from '../rules/checks/text-lengths.ts';
import { typeProblems } from '../checks/type-problems.ts';
import { transactionProblems, writesWhenTrying } from '../rules/checks/write-transactions.ts';
import { unreachableCode } from '../checks/unreachable-code.ts';
import { UnusedMembers } from '../checks/unused-members.ts';
import { unusedNames } from '../checks/unused-names.ts';

const isReported = (problem: CodeProblem): problem is CodeProblem<ReportedProblemCode> => isReportedCode(problem.code);

export interface ReportedProblem extends CodeProblem<ReportedProblemCode> {
  /** Of a code rule, as the project decides; of others `lookOf` says it. */
  severity?: Severity;
}

/** Everything to show beside the errors of syntax, piece by piece: between two pieces the caller may do something else, or stop. */
export function* problemsToReport(
  doc: CalDocument,
  meanings: Meanings,
  { testCode: signs = testCodeSigns(), rules, languages = [] }: CheckSettings = {},
): Generator<ReportedProblem[]> {
  const routines = new Routines(doc);
  const filter = new ReportFilter(doc, routines);
  const testCode = new TestCode(doc, signs);
  const members = new UnusedMembers(doc, routines);
  const judge = rules && new RuleJudge(doc, rules);
  const hasRules = rules !== undefined;
  const surroundings = { doc, meanings, routines, hasRules, mostPoints: rules && limitFor(rules, 'complex-function') };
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
  for (const problems of rules ? translationProblems(doc, languages) : []) {
    yield reported(problems);
  }
  for (const piece of meanings.pieces()) {
    yield reported(meaningProblems(piece, surroundings));
    for (const offset of unsettledIn(piece, meanings)) {
      filter.doubt(offset);
    }
    members.add(piece);
  }
  for (const problems of members.problems(meanings)) {
    yield reported(problems.map((problem) => ({ ...problem, details: [doc.text.slice(problem.start, problem.end)] })));
  }
  const counts = (code: ReportedProblemCode, start: number) => judged({ code, start, end: start }).length > 0;
  for (const routine of routines.all) {
    yield [...unneededSilencings(filter.unneededIn(routine), counts)].flatMap(judged);
  }
}

/** Of texts that stand outside of statements, as far as they can be judged without knowing any name. */
function* translationProblems(doc: CalDocument, languages: readonly string[]): Generator<Iterable<CodeProblem>> {
  for (const { entry, isField } of entriesIn(doc, { node: doc.root, start: 0 })) {
    yield optionCaptionProblems(doc, entry, isField);
  }
  yield* missingTranslations(doc, languages);
}

/** Where something is named that another object decides, and that object cannot be seen. */
function* unsettledIn({ declared, code }: Piece, meanings: Meanings): Generator<number> {
  for (const name of declared) {
    if (!isSettled(name, meanings)) {
      yield name.start;
    }
  }
  for (const { place, names } of code) {
    if (!names.every((name) => isSettled(name, meanings))) {
      yield place.start;
    }
  }
}

/** Nothing about it depends on an object that is missing, exists twice, or has errors. */
function isSettled({ meaning, unsure, mayDiffer }: Binding, meanings: Meanings): boolean {
  if (unsure || mayDiffer || meaning.is === 'unknown') {
    return false;
  }
  if (meaning.is === 'object' || meaning.is === 'trigger event') {
    return meaning.object !== undefined;
  }
  return meaning.is !== 'platform function' || !meaning.table || meanings.table(meaning.table) !== undefined;
}

/** For a report on a whole project, which leaves out what is only unused or old in objects of others (F-WSP-12). An error there may come from a change of ours. */
export function problemsOfProject(doc: CalDocument, meanings: Meanings, settings: CheckSettings): ReportedProblem[] {
  const judge = settings.rules && new RuleJudge(doc, settings.rules);
  return [...problemsToReport(doc, meanings, settings)]
    .flat()
    .filter(({ code, start }) => lookOf(code) === undefined || !judge || judge.isOurs(start));
}

interface Surroundings {
  doc: CalDocument;
  meanings: Meanings;
  routines: Routines;
  /** Without the project's rule file nothing that a rule finds is shown. */
  hasRules: boolean;
  /** Of a function that is still easy to follow; undefined when nobody asks. */
  mostPoints?: number;
}

function* meaningProblems(piece: Piece, surroundings: Surroundings): Generator<CodeProblem> {
  const { doc, routines } = surroundings;
  const read = new Map<CodeWithNames, ExpressionTypes>();
  const typesOf = (code: CodeWithNames) => {
    const types = read.get(code) ?? new ExpressionTypes(doc.text, code.names);
    read.set(code, types);
    return types;
  };
  for (const { start, end, code, details = [] } of nameProblems(piece)) {
    yield { code, start, end, details: [doc.text.slice(start, end), ...details] };
  }
  for (const { code, start, end } of unusedNames(doc, piece, routines)) {
    yield { code, start, end, details: [doc.text.slice(start, end)] };
  }
  for (const { code, start, end, details = [] } of obsoleteNames(piece)) {
    yield { code, start, end, details: [doc.text.slice(start, end), ...details] };
  }
  if (surroundings.hasRules) {
    yield* namesByRules(piece, doc, typesOf);
  }
  for (const code of piece.code) {
    const { place } = code;
    const known = typesOf(code);
    yield* unreachableCode(place, known);
    if (surroundings.hasRules) {
      yield* codeByRules(code, known, surroundings);
    }
    for (const { start, end, code: problem, types } of typeProblems(place, known)) {
      yield { code: problem, start, end, details: [doc.text.slice(start, end), ...types.map(({ kind }) => kind)] };
    }
  }
}

function* namesByRules(
  piece: Piece,
  doc: CalDocument,
  typesOf: (code: CodeWithNames) => ExpressionTypes,
): Generator<CodeProblem> {
  for (const { meaning } of piece.declared) {
    if (meaning.is === 'variable' && meaning.variable.constant) {
      yield* placeholderProblems(doc, meaning.variable.constant);
    }
  }
  yield* variableHints(piece, typesOf);
}

function* codeByRules(code: CodeWithNames, types: ExpressionTypes, surroundings: Surroundings): Generator<CodeProblem> {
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
  { doc, routines, mostPoints }: Surroundings,
): Generator<CodeProblem> {
  const routine =
    mostPoints && code.place.node.kind === SyntaxKind.Block ? routines.around(code.place.start) : undefined;
  if (routine && mostPoints) {
    yield* complexFunctions(doc, { routine, code, types, limit: mostPoints });
  }
}

function* writesInTryFunction(
  { place }: CodeWithNames,
  types: ExpressionTypes,
  { doc, routines, meanings }: Surroundings,
): Generator<CodeProblem> {
  const routine = routines.around(place.start);
  if (routine && attributesOf(doc, routine.place).includes('tryfunction')) {
    yield* writesWhenTrying(place, types, meanings);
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

/** Of a check that does not count there nobody knows whether it would find something. */
function* unneededSilencings(
  unneeded: Iterable<{ place: Placed; codes: string[] }>,
  counts: (code: ReportedProblemCode, start: number) => boolean,
) {
  for (const { place, codes } of unneeded) {
    const { start } = place;
    const useless = codes.filter((code) => canBeSilenced(code) && counts(code, start));
    if (useless.length) {
      yield { code: 'useless-silencing' as const, start, end: endOf(place), details: [useless.join(', ')] };
    }
  }
}
