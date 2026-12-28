import { type Green, Green as Node, type NodeProblem, type ProblemCode, token } from './green.ts';
import { K } from './kinds.ts';

interface Frame {
  kind: number;
  start: number;
  children: Green[];
  problems: NodeProblem[] | null;
}

/** Builds the tree from left to right. `pos` is the end of what has been added; every added element starts there. */
export class Builder {
  readonly text: string;
  pos: number;
  private frames: Frame[] = [];
  private frame: Frame = { kind: K.Document, start: 0, children: [], problems: null };
  /** Where something unclosed begins whose end was searched for through the whole file: far-away text has influenced the tree there. */
  readonly far = new Set<number>();

  constructor(text: string, pos = 0) {
    this.text = text;
    this.pos = pos;
    this.frame.start = pos;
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
    this.frame.children.push(token(K.Missing, 0));
  }

  open(kind: number) {
    this.frames.push(this.frame);
    this.frame = { kind, start: this.pos, children: [], problems: null };
  }
  close(): Green {
    const { kind, children, problems } = this.frame;
    const node = new Node(kind, 0, children, problems);
    this.frame = this.frames.pop()!;
    this.frame.children.push(node);
    return node;
  }
  mark() {
    return this.frame.children.length;
  }
  /** Opens a node around everything added since `mark`. */
  openAt(mark: number, kind: number) {
    const children = this.frame.children.splice(mark);
    let width = 0;
    for (const c of children) {
      width += c.width;
    }
    const start = this.pos - width;
    // Problems found inside the wrapped part stay with the outer node: they are relative to it.
    this.frames.push(this.frame);
    this.frame = { kind, start, children, problems: null };
  }
  /** How many problems were found so far. */
  found = 0;
  problem(code: ProblemCode, at: number, width: number, detail?: string) {
    this.found++;
    const p: NodeProblem = { at: at - this.frame.start, width, code };
    if (detail !== undefined) {
      p.detail = detail;
    }
    (this.frame.problems ??= []).push(p);
  }
  /** The finished root, or the single node built by a partial parse. */
  take(): Green {
    return this.frame.children[0];
  }
}
