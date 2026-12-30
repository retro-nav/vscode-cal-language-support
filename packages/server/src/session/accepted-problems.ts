import type { Baseline, CodeProblem, FindingKey, FindingKeys } from '@cal/core';

type WithKey<Problem> = Problem & { key?: FindingKey };

/** Only those get a key that the baseline may accept. */
export function withKeys<Problem extends CodeProblem>(
  problems: readonly Problem[],
  keys: FindingKeys,
  accepted: Baseline,
): readonly WithKey<Problem>[] {
  return accepted.size
    ? problems.map((problem) =>
        accepted.mayAccept(keys.objectAt(problem.start), problem.code)
          ? { ...problem, key: keys.of(problem) }
          : problem,
      )
    : problems;
}

/** Of equal ones the last in the text are new, as in a check of the whole project (Q-COR-5). */
export function withoutAccepted<Problem extends CodeProblem>(
  problems: readonly WithKey<Problem>[],
  accepted: Baseline,
): readonly WithKey<Problem>[] {
  const known = problems
    .flatMap((problem) => (problem.key ? [{ problem, key: problem.key }] : []))
    .sort((a, b) => a.problem.start - b.problem.start);
  if (!known.length) {
    return problems;
  }
  const { isNew } = accepted.compare(known.map(({ key }) => key));
  const left = new Set(known.filter((_, i) => !isNew[i]).map(({ problem }) => problem));
  return problems.filter((problem) => !left.has(problem));
}
