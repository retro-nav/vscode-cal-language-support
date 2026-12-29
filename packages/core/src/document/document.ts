import type { Green, NodeProblem } from '../syntax/green.ts';
import { SyntaxKind, isTrivia } from '../syntax/kinds.ts';
import { type Edit, Rereading } from './rereading.ts';
import { Parser } from '../parser/structure.ts';
import { type Placed, childrenOf, innermost } from './tree.ts';

export type { Edit } from './rereading.ts';
export { type Placed, childrenOf } from './tree.ts';

/** More changes at once than this, as from Replace All, and reading everything once is faster. */
const MAX_EDITS = 8;

/** The text after changes that stand in it from the last to the first. */
export function applyEdits(text: string, edits: readonly Edit[]): string {
  const pieces: string[] = [];
  let restEnd = text.length;
  for (const edit of edits) {
    pieces.push(text.slice(edit.end, restEnd), edit.text);
    restEnd = edit.start;
  }
  return text.slice(0, restEnd) + pieces.reverse().join('');
}

/** Source text with its tree, kept up to date through edits. */
export class CalDocument {
  text: string;
  root: Green;
  /**
   * Places whose reading depends on text far away: an unclosed comment ends where the next `}` is, wherever that may be.
   * After an edit elsewhere, the parts that hold them are read again as well.
   */
  private farSearches: number[];
  /** How the last change was read: useful to measure and to test. */
  lastParse: 'full' | 'part' = 'full';

  constructor(text: string, parser = new Parser(text)) {
    this.text = text;
    this.root = parser.document();
    this.farSearches = [...parser.farSearches];
  }
  /** Without local variables and statements: about what a file declares, for the index. Such a document must not be edited. */
  static declarations(text: string): CalDocument {
    const parser = new Parser(text);
    parser.declarationsOnly = true;
    return new CalDocument(text, parser);
  }

  edit(edit: Edit) {
    if (!this.tryEdit(edit)) {
      this.readAll();
    }
  }
  /** Several changes at once, the last one in the text first, so that none moves another. Everything is read at most once. */
  editAll(edits: readonly Edit[]) {
    if (edits.length > MAX_EDITS) {
      this.text = applyEdits(this.text, edits);
      this.readAll();
      return;
    }
    for (const [index, edit] of edits.entries()) {
      if (!this.tryEdit(edit)) {
        // This change is in the text already.
        this.text = applyEdits(this.text, edits.slice(index + 1));
        this.readAll();
        return;
      }
    }
  }
  /** Another document with these changes, in the order of the text; this one stays as it is. */
  changed(edits: readonly Edit[]): CalDocument {
    const copy: CalDocument = Object.assign(Object.create(CalDocument.prototype), this);
    copy.editAll(edits.toReversed());
    return copy;
  }
  /** Changes the text, and the tree as far as reading a part is enough. False when everything has to be read. */
  private tryEdit(edit: Edit): boolean {
    const rereading = new Rereading(this.text, this.root, this.farSearches, edit);
    this.text = rereading.text;
    const farSearches = rereading.run();
    if (!farSearches) {
      return false;
    }
    this.farSearches = farSearches;
    this.lastParse = 'part';
    return true;
  }
  private readAll() {
    const parser = new Parser(this.text);
    this.root = parser.document();
    this.farSearches = [...parser.farSearches];
    this.lastParse = 'full';
  }

  /** All problems, in the order of the text. Parts without any are not visited. */
  problems(): (NodeProblem & { start: number })[] {
    const found: (NodeProblem & { start: number })[] = [];
    const waiting: Placed[] = [{ node: this.root, start: 0 }];
    for (let place = waiting.pop(); place; place = waiting.pop()) {
      const { node, start } = place;
      for (const problem of node.problems ?? []) {
        found.push({ ...problem, start: start + problem.at });
      }
      let at = start;
      for (const child of node.children ?? []) {
        if (child.hasProblem) {
          waiting.push({ node: child, start: at });
        }
        at += child.width;
      }
    }
    return found.sort((a, b) => a.start - b.start);
  }

  /** Number of parts that were not understood (Q-COR-6). */
  gaps(): number {
    let count = 0;
    const waiting = [this.root];
    for (let node = waiting.pop(); node; node = waiting.pop()) {
      if (node.kind === SyntaxKind.NotUnderstood) {
        count++;
      }
      for (const child of node.children ?? []) {
        if (child.hasGap) {
          waiting.push(child);
        }
      }
    }
    return count;
  }

  /** The nodes around a position, from the file down to the token. */
  pathAt(offset: number): Placed[] {
    const path: Placed[] = [{ node: this.root, start: 0 }];
    for (;;) {
      const inner = childMeantAt(innermost(path), offset);
      if (!inner) {
        return path;
      }
      path.push(inner);
    }
  }
  slice(place: Placed) {
    return this.text.slice(place.start, place.start + place.node.width);
  }
}

/** At the end of a word, the word is meant and not the space or sign after it. */
function childMeantAt(place: Placed, offset: number): Placed | undefined {
  let before: Placed | undefined;
  for (const child of childrenOf(place)) {
    if (child.start > offset) {
      break;
    }
    const end = child.start + child.node.width;
    if (end > offset) {
      return before && isSpaceOrSign(child.node) ? before : child;
    }
    if (end === offset && child.node.width > 0) {
      before = child;
    }
  }
  return before;
}
const isSpaceOrSign = ({ kind, children }: Green) =>
  isTrivia(kind) || (!children && kind >= SyntaxKind.Plus && kind <= SyntaxKind.RBrace);
