import { Green, type NodeProblem, type ProblemCode, token } from './green.ts';
import { SyntaxKind } from './kinds.ts';

interface Frame {
  readonly kind: number;
  readonly start: number;
  readonly children: Green[];
  problems: NodeProblem[] | null;
}

/** Builds the tree from left to right. `pos` is the end of what has been added; every added element starts there. */
export class Builder {
  readonly text: string;
  pos: number;
  /** Where something begins whose end was searched for through the whole file: text far away has influenced the tree there. */
  readonly farSearches = new Set<number>();
  protected problemCount = 0;
  private readonly outerFrames: Frame[] = [];
  private frame: Frame;

  constructor(text: string, pos = 0) {
    this.text = text;
    this.pos = pos;
    this.frame = { kind: SyntaxKind.Document, start: pos, children: [], problems: null };
  }

  /** Adds a token that ends at `end`; nothing if it would be empty. */
  leaf(kind: number, end: number) {
    if (end <= this.pos) {
      return;
    }
    this.frame.children.push(token(kind, end - this.pos));
    this.pos = end;
  }
  missing() {
    this.frame.children.push(token(SyntaxKind.Missing, 0));
  }

  open(kind: number) {
    this.outerFrames.push(this.frame);
    this.frame = { kind, start: this.pos, children: [], problems: null };
  }
  close(): Green {
    const { kind, children, problems } = this.frame;
    const outer = this.outerFrames.pop();
    if (!outer) {
      throw new Error('A node was closed that was not opened');
    }
    const node = new Green(kind, 0, children, problems);
    this.frame = outer;
    outer.children.push(node);
    return node;
  }
  /** A place among the elements of the open node, for `openAt`. */
  mark() {
    return this.frame.children.length;
  }
  /** Opens a node around everything added since `mark`. */
  openAt(mark: number, kind: number) {
    const children = this.frame.children.splice(mark);
    let width = 0;
    for (const child of children) {
      width += child.width;
    }
    // Problems found inside the wrapped part stay with the outer node: they are relative to it.
    this.outerFrames.push(this.frame);
    this.frame = { kind, start: this.pos - width, children, problems: null };
  }
  problem(code: ProblemCode, at: number, width: number, detail?: string) {
    this.problemCount++;
    const problem: NodeProblem = { at: at - this.frame.start, width, code };
    if (detail !== undefined) {
      problem.detail = detail;
    }
    this.frame.problems ??= [];
    this.frame.problems.push(problem);
  }
  /** The finished root, or the single node built by a partial parse. */
  take(): Green {
    return this.frame.children[0];
  }
}
