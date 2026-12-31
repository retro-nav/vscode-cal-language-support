import { isSeenWhole } from '../../meaning/binding/call-forms.ts';
import type { CalDocument, Placed } from '../../document/document.ts';
import { endOf } from '../../document/place-queries.ts';
import type { Binding } from '../../meaning/binding/binding.ts';
import type { CodeWithNames, Meanings, Piece } from '../../meaning/meanings.ts';
import { ExpressionTypes } from '../../meaning/typing/expression-types.ts';
import type { CodeProblem } from '../checks/code-problem.ts';
import { type CheckSettings, RuleJudge, limitFor } from '../rules/rule-judge.ts';
import { obsoleteNames } from '../checks/obsolete-names.ts';
import { type Severity, isNormalInTests, isRuleCode } from '../rules/code-rules.ts';
import { type ReportedProblemCode, isReportedCode, lookOf } from './problem-list.ts';
import { routineProblems } from '../checks/routine-problems.ts';
import { Routines } from '../checks/routines.ts';
import { ReportFilter } from './report-filter.ts';
import { nameProblems } from '../checks/semantic-problems.ts';
import { type CodeSurroundings, codeByRules, namesByRules, textsByRules } from '../rules/rule-problems.ts';
import { type Silencing, silencingsIn } from './silencing.ts';
import { TestCode, testCodeSigns } from '../checks/test-code.ts';
import { typeProblems } from '../checks/type-problems.ts';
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
  for (const problems of rules ? textsByRules(doc, languages) : []) {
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
function isSettled(name: Binding, meanings: Meanings): boolean {
  const { meaning } = name;
  if (!isSeenWhole(name) || meaning.is === 'unknown') {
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

interface Surroundings extends CodeSurroundings {
  /** Without the project's rule file nothing that a rule finds is shown. */
  hasRules: boolean;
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
    yield* namesByRules(doc, piece, typesOf);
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

function* silencingProblems(doc: CalDocument, routine: Placed): Generator<CodeProblem<ReportedProblemCode>> {
  for (const { place, refused, missing } of silencingsIn(doc, routine)) {
    const { start } = place;
    const end = endOf(place);
    if (refused.length) {
      yield { code: 'cannot-be-silenced', start, end, details: [refused.join(', ')] };
    } else if (missing) {
      yield { code: 'incomplete-silencing', start, end, details: [missing] };
    }
  }
}

/** Of a check that does not count there nobody knows whether it would find something. */
function* unneededSilencings(
  unneeded: Iterable<Pick<Silencing, 'place' | 'codes'>>,
  counts: (code: ReportedProblemCode, start: number) => boolean,
) {
  for (const { place, codes } of unneeded) {
    const { start } = place;
    const useless = codes.filter((code) => counts(code, start));
    if (useless.length) {
      yield { code: 'useless-silencing' as const, start, end: endOf(place), details: [useless.join(', ')] };
    }
  }
}
