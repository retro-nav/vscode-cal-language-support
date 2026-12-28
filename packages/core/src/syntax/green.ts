import { SyntaxKind } from './kinds.ts';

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

/** What was worked out from a node and all below it. Forgotten when something inside the node is read again. */
export const derivedFacts = new WeakMap<Green, unknown>();

/**
 * An element of the syntax tree. It knows its width but not its position: an edit then changes only the elements around it,
 * and equal tokens can share one object. Together the leaves cover every character of the source.
 */
export class Green {
  readonly kind: number;
  width: number;
  readonly children: Green[] | null;
  problems: NodeProblem[] | null;
  flags: number;
  /** Something was reported at the token behind this element, so nothing else is reported there. */
  reportedBehind = false;

  constructor(kind: number, width: number, children: Green[] | null, problems: NodeProblem[] | null) {
    this.kind = kind;
    this.width = width;
    this.children = children;
    this.problems = problems;
    this.flags = 0;
    this.refresh();
  }
  /** Recomputes what is derived from the children. */
  refresh() {
    let flags = (this.problems ? HAS_PROBLEM : 0) | (this.kind === SyntaxKind.NotUnderstood ? HAS_GAP : 0);
    if (this.children) {
      let width = 0;
      for (const child of this.children) {
        width += child.width;
        flags |= child.flags;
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

/** Tokens narrower than this share one object for each kind and width. */
const SHARED_WIDTHS = 64;
const TOKEN_KINDS = 100;
const sharedTokens: (Green | undefined)[] = new Array(TOKEN_KINDS * SHARED_WIDTHS);

export function token(kind: number, width: number): Green {
  if (width >= SHARED_WIDTHS) {
    return new Green(kind, width, null, null);
  }
  const place = kind * SHARED_WIDTHS + width;
  let shared = sharedTokens[place];
  if (!shared) {
    shared = new Green(kind, width, null, null);
    sharedTokens[place] = shared;
  }
  return shared;
}
