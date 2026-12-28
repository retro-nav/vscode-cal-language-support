import { K } from './kinds.ts';

/** A problem, placed relative to the start of the node that holds it, so that a node can be moved without being changed. */
export interface NodeProblem {
  at: number;
  width: number;
  code: ProblemCode;
  detail?: string;
}

/** Stable codes: users switch them off by name (F-DIA-6). */
export const problems = {
  'semicolon-before-else': {
    rule: 'SEM-002',
    message: "Remove the ';': it ends the IF, so this ELSE has nothing to belong to.",
  },
  'missing-semicolon': { rule: 'STM-001', message: "';' is missing between two statements." },
  'missing-token': { rule: 'SEM-001', message: "'{0}' is missing." },
  'missing-expression': { rule: 'SEM-001', message: 'A value is missing here.' },
  'missing-name': { rule: 'SEM-001', message: 'A name is missing here.' },
  unexpected: { rule: 'SEM-001', message: "'{0}' does not belong here." },
  'assign-with-equals': { rule: 'SEM-001', message: "Use ':=' to assign; '=' compares." },
  'unclosed-text': { rule: 'LEX-032', message: "The text is not closed: ' is missing." },
  'unclosed-name': { rule: 'LEX-002', message: 'The name is not closed: " is missing.' },
  'unclosed-comment': { rule: 'LEX-042', message: "The comment is not closed: '}' is missing." },
  'skipped-argument': { rule: 'EXP-021', message: 'An argument is missing. Only the last arguments can be left out.' },
  'too-deep': { rule: 'SEM-001', message: 'This is nested too deeply to be read.' },
} as const;
export type ProblemCode = keyof typeof problems;

const HAS_PROBLEM = 1;
const HAS_GAP = 2;

/**
 * An element of the syntax tree. It knows its width but not its position: an edit then changes only the elements around it,
 * and equal tokens can share one object. Together the leaves cover every character of the source.
 */
/** What was worked out from a node and all below it. Forgotten when something inside the node is read again. */
export const derived = new WeakMap<Green, unknown>();

export class Green {
  readonly kind: number;
  width: number;
  readonly children: Green[] | null;
  problems: NodeProblem[] | null;
  flags: number;
  /** Something was reported at the token behind this element, so nothing else is reported there. */
  spills = false;
  constructor(kind: number, width: number, children: Green[] | null, found: NodeProblem[] | null) {
    this.kind = kind;
    this.width = width;
    this.children = children;
    this.problems = found;
    this.flags = 0;
    this.refresh();
  }
  /** Recomputes what is derived from the children. */
  refresh() {
    let flags = (this.problems ? HAS_PROBLEM : 0) | (this.kind === K.NotUnderstood ? HAS_GAP : 0);
    if (this.children) {
      let width = 0;
      for (const c of this.children) {
        width += c.width;
        flags |= c.flags;
      }
      this.width = width;
    }
    this.flags = flags;
  }
  get hasProblem() {
    return (this.flags & HAS_PROBLEM) !== 0;
  }
  get hasGap() {
    return (this.flags & HAS_GAP) !== 0;
  }
}

const SHARED = 64;
const shared: (Green | undefined)[] = new Array(100 * SHARED);
export function token(kind: number, width: number): Green {
  if (width >= SHARED) {
    return new Green(kind, width, null, null);
  }
  return (shared[kind * SHARED + width] ??= new Green(kind, width, null, null));
}
