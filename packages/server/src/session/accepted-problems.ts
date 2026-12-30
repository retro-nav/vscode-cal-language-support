import { type Baseline, type CalDocument, type CodeProblem, type FindingKey, findingKey } from '@cal/core';

type WithKey<Problem> = Problem & { key?: FindingKey };

/** Finding a key takes time, so only those get one that the baseline may accept. */
export const withKeys = <Problem extends CodeProblem>(
  doc: CalDocument,
  problems: readonly Problem[],
  accepted: Baseline,
): WithKey<Problem>[] =>
  problems.map((problem) =>
    accepted.knowsCode(problem.code) ? { ...problem, key: findingKey(doc, problem) } : problem,
  );

/** Of equal ones the last in the text are new, as in a check of the whole project (Q-COR-5). */
export function withoutAccepted<Problem extends CodeProblem>(
  problems: readonly WithKey<Problem>[],
  accepted: Baseline,
): WithKey<Problem>[] {
  const known = problems
    .flatMap((problem) => (problem.key ? [{ problem, key: problem.key }] : []))
    .sort((a, b) => a.problem.start - b.problem.start);
  const { isNew } = accepted.compare(known.map(({ key }) => key));
  const left = new Set(known.filter((_, i) => !isNew[i]).map(({ problem }) => problem));
  return problems.filter((problem) => !left.has(problem));
}
