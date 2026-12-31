import { LAYOUT_SECTIONS, layoutEnd } from '../parser/structure.ts';
import { type Green, type NodeProblem, derivedFacts, token } from '../syntax/green.ts';
import { SyntaxKind } from '../syntax/kinds.ts';
import { type Part, type Span, codeSectionAround, partAround, partAt, pathToStart, sectionAround } from './parts.ts';
import { Parser } from '../parser/structure.ts';
import { type Placed, childNodes, endOf, innermost, isDeclaration, isDeclarationBehind, isGapBehind } from './tree.ts';

export interface Edit {
  start: number;
  end: number;
  text: string;
}

/** What was read again, by its place in the old text, and the places in it whose reading depends on text far away. */
interface Reread extends Span {
  farSearches: number[];
}
/**
 * `untouched`: what stands behind the part has changed too, and the tree is as it was.
 * `spoiled`: that was seen too late, and only reading everything helps.
 */
type Outcome = Reread | 'untouched' | 'spoiled';

/** With more such places than this, reading everything is simpler than checking each of them. */
const MAX_FAR_SEARCHES = 8;
/** These marks are searched for through the whole file (FMT-022). */
const LAYOUT_END = new RegExp([...LAYOUT_SECTIONS].map(layoutEnd).join('|'));
const LONGEST_LAYOUT_END = 20;
const LINE_BREAK = /[\r\n]/;
const TEXT_ON_LINE = /^[ \t]*\S/;
const HEADER_ON_LINE = /^[ \t]*(?:OBJECT[ \t]|[A-Z][A-Z-]+[ \t]*[\r\n])/i;
const LONGEST_HEADER = 200;
/** What is not space for the parser: control characters are. */
const VISIBLE = /[^\s\x00-\x1f]/;

/** Walks over the children of a node with their places in the old text. */
class ChildCursor {
  readonly children: readonly Green[];
  index: number;
  start: number;

  constructor(children: readonly Green[], index: number, start: number) {
    this.children = children;
    this.index = index;
    this.start = start;
  }
  get child(): Green | undefined {
    return this.children[this.index];
  }
  next() {
    this.start += this.child?.width ?? 0;
    this.index++;
  }
}

/** One change to a text. Reads the parts again that it has touched, and puts them in their places in the tree. */
export class Rereading {
  readonly text: string;
  private readonly root: Placed;
  private readonly oldText: string;
  private readonly farSearches: readonly number[];
  private readonly change: Span;
  /** The end of what was typed, in the new text. */
  private readonly typedEnd: number;
  /** How far everything behind the change has moved. */
  private readonly shift: number;

  constructor(oldText: string, root: Green, farSearches: readonly number[], edit: Edit) {
    this.oldText = oldText;
    this.text = oldText.slice(0, edit.start) + edit.text + oldText.slice(edit.end);
    this.root = { node: root, start: 0 };
    this.farSearches = farSearches;
    this.change = { start: edit.start, end: edit.end };
    this.typedEnd = edit.start + edit.text.length;
    this.shift = edit.text.length - (edit.end - edit.start);
  }

  /** Changes the tree. The far places of the new text, or null when everything has to be read. */
  run(): number[] | null {
    if (this.farSearches.length > MAX_FAR_SEARCHES || this.touchesLayoutEnd()) {
      return null;
    }
    // Looked up before the tree changes.
    const farParts = this.farSearches.map((at) => ({ at, part: this.farPartAt(at) }));
    const reread = this.rereadChange();
    if (typeof reread === 'string') {
      return null;
    }
    const farSearches = [...reread.farSearches];
    const isDone = new Set<number>();
    for (const { at, part } of farParts) {
      if (at >= reread.start && at < reread.end) {
        continue;
      }
      if (!part) {
        return null;
      }
      const { start } = innermost(part.path);
      if (isDone.has(start)) {
        continue;
      }
      isDone.add(start);
      const found = this.rereadFar(part, reread.start);
      if (!found) {
        return null;
      }
      farSearches.push(...found);
    }
    return farSearches;
  }
  private touchesLayoutEnd(): boolean {
    const { start, end } = this.change;
    const holdsMark = (text: string, to: number) =>
      LAYOUT_END.test(text.slice(Math.max(0, start - LONGEST_LAYOUT_END), to + LONGEST_LAYOUT_END));
    return holdsMark(this.oldText, end) || holdsMark(this.text, this.typedEnd);
  }

  private farPartAt(at: number): Part | null {
    const isInChange = at >= this.change.start && at < this.change.end;
    return isInChange ? null : partAt(this.oldText, this.root, at);
  }
  /** Reads a part again whose reading may have looked at the change. */
  private rereadFar({ path, context }: Part, rereadStart: number): number[] | null {
    const { node, start } = innermost(path);
    // Nothing before the edited part has moved; everything behind it has, by the same distance.
    const newPath = pathToStart(this.root, start > rereadStart ? start + this.shift : start, node.kind);
    if (!newPath) {
      return null;
    }
    const outcome = this.rereadPart({ path: newPath, context }, 0);
    return typeof outcome === 'string' ? null : outcome.farSearches;
  }

  /** Tries ever larger parts around the change. */
  private rereadChange(): Outcome {
    const part = partAround(this.oldText, this.root, this.change);
    let outcome = part ? this.rereadPart(part, this.shift, this.typedEnd) : 'untouched';
    if (outcome === 'untouched') {
      outcome = this.rereadDeclarations();
    }
    if (outcome === 'untouched') {
      const section = sectionAround(this.text, this.root, this.change);
      outcome = section ? this.rereadPart(section, this.shift, this.typedEnd) : 'untouched';
    }
    return outcome;
  }

  /** `typedEnd` is the end of the new text, if there is any in the part. */
  private rereadPart({ path, context }: Part, shift: number, typedEnd?: number): Outcome {
    const place = innermost(path);
    const { node, start } = place;
    const next = endOf(place) + shift;
    if (typedEnd !== undefined && this.mayChangeLineBehind(node, typedEnd, next)) {
      return 'untouched';
    }
    const parser = new Parser(this.text, start);
    const fresh = parser.part(node.kind, context);
    const end = start + fresh.width;
    const siblings = childNodes(path[path.length - 2].node);
    const index = siblings.indexOf(node);
    const farSearches = [...parser.farSearches];
    if (
      changesWhatFollows(fresh, siblings, index) ||
      farSearches.some((at) => at <= start || at >= end) // it belongs to what follows
    ) {
      return 'untouched';
    }
    if (end !== next && (typedEnd === undefined || !this.fitSpaceBehind(siblings, index, end, next))) {
      return 'untouched';
    }
    siblings[index] = fresh;
    if (!refreshOuter(path, start + node.width, shift)) {
      return 'spoiled';
    }
    return { start, end: start + node.width, farSearches };
  }
  /**
   * What follows on the same line may count only at the beginning of a line, and that has changed.
   * Behind a property only a section or object does.
   */
  private mayChangeLineBehind(node: Green, typedEnd: number, next: number): boolean {
    const counts = node.kind === SyntaxKind.Property ? HEADER_ON_LINE : TEXT_ON_LINE;
    return (
      !LINE_BREAK.test(this.text.slice(typedEnd, next)) && counts.test(this.text.slice(next, next + LONGEST_HEADER))
    );
  }
  /**
   * A comment that is opened or closed at the end takes the space behind the part, or gives it back.
   * The part now ends at `end` and not at `next`. False when more than space is concerned.
   */
  private fitSpaceBehind(siblings: Green[], index: number, end: number, next: number): boolean {
    const { kind } = siblings[index];
    const behind = siblings[index + 1];
    if (kind === SyntaxKind.Property || kind === SyntaxKind.Section || behind?.width === 0) {
      return false;
    }
    const isSpace = behind?.kind === SyntaxKind.Whitespace;
    const spaceEnd = isSpace ? next + behind.width : next;
    if (end > spaceEnd || VISIBLE.test(this.text.slice(Math.min(end, next), spaceEnd))) {
      return false;
    }
    const space = end === spaceEnd ? [] : [token(SyntaxKind.Whitespace, spaceEnd - end)];
    siblings.splice(index + 1, isSpace ? 1 : 0, ...space);
    return true;
  }

  /**
   * For a change between functions, or to where one begins or ends: reads from two functions earlier, because each looks at
   * the beginning of the next, until a function begins where one began before. From there on nothing can be different.
   */
  private rereadDeclarations(): Outcome {
    const { change, shift } = this;
    const code = codeSectionAround(this.text, this.root, change.start);
    if (!code) {
      return 'untouched';
    }
    const { path, inside } = code;
    const section = innermost(path);
    const children = childNodes(section.node);
    const cursor = new ChildCursor(children, inside.index, inside.start);
    const first = passSecondFunctionBefore(cursor, change.start);
    while (cursor.child && cursor.start <= change.end) {
      cursor.next();
    }
    const parser = new Parser(this.text, first.start);
    const fresh = parser.run((at) => {
      while (cursor.child && (cursor.start + shift < at || !isDeclaration(cursor.child))) {
        cursor.next();
      }
      return cursor.child !== undefined && cursor.start + shift === at;
    });
    const farSearches = [...parser.farSearches];
    if (
      !fresh ||
      // Whether an object has its documentation counts at the end of the section.
      children.slice(first.index, cursor.index).some((child) => child.kind === SyntaxKind.DocumentationTrigger) ||
      farSearches.some((at) => at >= cursor.start + shift)
    ) {
      return 'untouched';
    }
    const { start, index } = first;
    const end = cursor.start;
    children.splice(index, cursor.index - index, ...childNodes(fresh));
    const replaced = { start: start - section.start, end: end - section.start };
    section.node.problems = joinProblems(section.node.problems, fresh.problems, replaced, shift);
    section.node.refresh();
    derivedFacts.delete(section.node);
    return refreshOuter(path, end, shift) ? { start, end, farSearches } : 'spoiled';
  }
}

/** Moves the cursor to the first child from `changeStart` on. Returns the second function before that, or where the cursor was. */
function passSecondFunctionBefore(cursor: ChildCursor, changeStart: number): { index: number; start: number } {
  let secondLast = { index: cursor.index, start: cursor.start };
  let last = secondLast;
  while (cursor.child && cursor.start < changeStart) {
    if (cursor.child.kind === SyntaxKind.Function) {
      secondLast = last;
      last = { index: cursor.index, start: cursor.start };
    }
    cursor.next();
  }
  return secondLast;
}

/** Does the new node report something else to what stands behind it than the old one, at `index`, did? */
function changesWhatFollows(fresh: Green, siblings: readonly Green[], index: number): boolean {
  const old = siblings[index];
  return (
    fresh.kind !== old.kind ||
    (fresh.reportedBehind !== old.reportedBehind && !isDeclarationBehind(siblings, index)) ||
    (fresh.hasProblem !== old.hasProblem && isGapBehind(siblings, index))
  );
}

/** The problems of a section of which one part was replaced. All places are relative to the section, those of `fresh` to the part. */
function joinProblems(
  old: readonly NodeProblem[] | null,
  fresh: readonly NodeProblem[] | null,
  replaced: Span,
  shift: number,
): NodeProblem[] | null {
  const moved = (problem: NodeProblem, distance: number) => ({ ...problem, at: problem.at + distance });
  const problems = [
    ...(old ?? []).filter(({ at }) => at < replaced.start),
    ...(fresh ?? []).map((problem) => moved(problem, replaced.start)),
    ...(old ?? []).filter(({ at }) => at >= replaced.end).map((problem) => moved(problem, shift)),
  ];
  return problems.length ? problems : null;
}

/**
 * Brings the nodes around the innermost one up to date, after a change that ended at `changeEnd` in the old text.
 * False if a problem beside one of them comes or goes with it.
 */
function refreshOuter(path: readonly Placed[], changeEnd: number, shift: number): boolean {
  for (let i = path.length - 2; i >= 0; i--) {
    const { node, start } = path[i];
    const { hasProblem } = node;
    for (const problem of node.problems ?? []) {
      if (start + problem.at >= changeEnd) {
        problem.at += shift;
      }
    }
    node.refresh();
    derivedFacts.delete(node);
    if (i > 0 && node.hasProblem !== hasProblem) {
      const siblings = childNodes(path[i - 1].node);
      if (isGapBehind(siblings, siblings.indexOf(node))) {
        return false;
      }
    }
  }
  return true;
}
