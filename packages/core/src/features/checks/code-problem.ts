/** Something wrong with code that can be read, and where. */
export interface CodeProblem<Code extends string = string> {
  code: Code;
  start: number;
  end: number;
  /** What the message says about this one: `{0}`, `{1}` … */
  details?: string[];
}
