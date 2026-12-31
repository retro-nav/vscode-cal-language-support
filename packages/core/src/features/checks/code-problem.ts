/** Something wrong with code that can be read, and where. */
export interface CodeProblem<Code extends string = string> {
  code: Code;
  start: number;
  end: number;
  /** What the message says about this one: `{0}`, `{1}` … */
  details?: string[];
}

/** `struck`: a name that is on its way out. `hint`: it works, and there is something better. */
export type Look = 'warning' | 'hint' | 'faded' | 'struck';

export interface ProblemDescription {
  /** The language rule behind it, in `docs/language`. */
  rule: string;
  message: string;
  /** An error, unless it says otherwise: C/SIDE accepts these. */
  look?: Look;
  /** No comment can silence it. */
  neverSilenced?: true;
  /** What has to be read without doubt before it is certain; without this, only the statement around it. */
  dependsOn?: 'function' | 'object';
}
