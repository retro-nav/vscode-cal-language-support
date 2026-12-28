/** What the build could not read or match. Collected, so that one run shows all of it. */
const problems: string[] = [];

export const reportProblem = (problem: string): void => {
  problems.push(problem);
};

/** Ends the process with an error when there was any. */
export function failOnProblems(): void {
  if (problems.length) {
    console.error(`\n${problems.length} problem(s):\n${problems.join('\n')}`);
    process.exit(1);
  }
}
