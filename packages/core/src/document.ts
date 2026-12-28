import { type Green, type NodeProblem, derived, token } from './green.ts';
import { K } from './kinds.ts';
import { type Context, Parser } from './structure.ts';

/** A node together with its place in the text. */
export interface Placed {
  node: Green;
  start: number;
}

export interface Edit {
  start: number;
  end: number;
  text: string;
}

/** What was read again, by its place in the old text, and the far places in it. */
interface Read {
  start: number;
  end: number;
  far: number[];
}

/** With more unclosed places than this, reading everything is simpler than checking each of them. */
const MAX_FAR = 8;
/** More changes at once than this, as from Replace All, and reading everything once is faster. */
const MAX_EDITS = 8;
const QUERY = /^OBJECT[ \t]+\[?[ \t]*Query\b/i;
const HEADER = /^[ \t]*(?:OBJECT[ \t]|[A-Z][A-Z-]+[ \t]*[\r\n])/i;

/** The text after changes that stand in it from the last to the first. */
export function applyEdits(text: string, edits: readonly Edit[]): string {
  const pieces: string[] = [];
  let rest = text.length;
  for (const e of edits) {
    pieces.push(text.slice(e.end, rest), e.text);
    rest = e.start;
  }
  return text.slice(0, rest) + pieces.reverse().join('');
}

/** Source text with its tree, kept up to date through edits. */
export class CalDocument {
  text: string;
  root!: Green;
  /**
   * Places whose reading depends on text far away: an unclosed comment ends where the next `}` is, wherever that may be.
   * After an edit elsewhere, the parts that hold them are read again as well.
   */
  private far: number[] = [];
  /** How the last change was read: useful to measure and to test. */
  lastParse: 'full' | 'part' = 'full';

  constructor(text: string) {
    this.text = text;
    this.readAll();
  }
  private readAll() {
    const parser = new Parser(this.text);
    this.root = parser.document();
    this.far = [...parser.far];
    this.lastParse = 'full';
  }

  edit(edit: Edit) {
    if (!this.tryEdit(edit)) {
      this.readAll();
    }
  }

  /** Several changes at once, the last one in the text first, so that none moves another. Everything is read at most once. */
  editAll(edits: readonly Edit[]) {
    let done = 0;
    if (edits.length <= MAX_EDITS) {
      while (done < edits.length && this.tryEdit(edits[done])) {
        done++;
      }
    }
    if (done === edits.length) {
      return;
    }
    // The change that could not be read in part is in the text already.
    this.text = applyEdits(this.text, edits.slice(edits.length <= MAX_EDITS ? done + 1 : 0));
    this.readAll();
  }

  /** Changes the text, and the tree as far as reading a part is enough. False when everything has to be read. */
  private tryEdit(edit: Edit): boolean {
    if (!this.editPart(edit)) {
      return false;
    }
    this.lastParse = 'part';
    return true;
  }
  private editPart({ start, end, text }: Edit): boolean {
    const old = this.text;
    const delta = text.length - (end - start);
    // Everything that needs the text as it was is looked up before it changes.
    const few = this.far.length <= MAX_FAR;
    const part = few ? this.partAround(start, end) : null;
    const others = few
      ? this.far.map((at) => ({ at, part: at >= start && at < end ? null : this.partAround(at, at, true) }))
      : [];
    this.text = old.slice(0, start) + text + old.slice(end);
    // This mark is searched for through the whole file (FMT-022).
    const mark = /END_OF_(?:RDLDATA|WORDLAYOUT)/;
    const near = (s: string, to: number) => mark.test(s.slice(Math.max(0, start - 20), to + 20));
    if (!few || near(old, end) || near(this.text, start + text.length)) {
      return false;
    }
    let read = part && this.readPart(part, delta, start + text.length);
    if (read === null) {
      read = this.readRun(start, end, delta);
    }
    if (read === null) {
      const section = this.sectionAround(start, end);
      read = section && this.readPart(section, delta, start + text.length);
    }
    if (!read) {
      return false;
    }
    const done = new Set<number>();
    for (const other of others) {
      if (other.at >= read.start && other.at < read.end) {
        continue;
      }
      const last = other.part?.path[other.part.path.length - 1];
      if (!last) {
        return false;
      }
      if (done.has(last.start)) {
        continue;
      }
      done.add(last.start);
      // Nothing before the edited part has moved; everything behind it has, by the same distance.
      const again = this.partAt(last.start > read.start ? last.start + delta : last.start, last.node.kind);
      const found = again && this.readPart({ path: again, context: other.part!.context }, 0);
      if (!found) {
        return false;
      }
      read.far.push(...found.far);
    }
    this.far = read.far;
    return true;
  }

  /** The section that holds the change behind its brace, unless it is code or a layout. For changes to the first line of an entry or property. */
  private sectionAround(start: number, end: number): { path: Placed[]; context: Context } | null {
    const path: Placed[] = [{ node: this.root, start: 0 }];
    let context: Context | null = null;
    let isQuery = false;
    for (;;) {
      const { node, start: from } = path[path.length - 1];
      let at = from;
      let next: Placed | undefined;
      for (const c of node.children ?? []) {
        if (at + c.width > start) {
          next = { node: c, start: at };
          break;
        }
        at += c.width;
      }
      if (
        !next ||
        (next.node.kind !== K.ObjectDecl && next.node.kind !== K.Section) ||
        end >= next.start + next.node.width
      ) {
        break;
      }
      if (next.node.kind === K.ObjectDecl) {
        isQuery = QUERY.test(this.text.slice(next.start, next.start + 40));
      } else {
        const children = next.node.children!;
        const brace = children.findIndex((c) => c.kind === K.LBrace);
        let inside = next.start;
        for (let i = 0; i <= brace; i++) {
          inside += children[i].width;
        }
        const section = this.text.slice(next.start, next.start + children[0].width);
        if (
          brace < 0 ||
          start < inside ||
          section === 'CODE' ||
          children.some((c) => c.kind === K.Raw || c.kind === K.OpaqueBlock)
        ) {
          break;
        }
        context = { section, isQuery, inEntry: false };
      }
      path.push(next);
    }
    return context && { path, context };
  }

  /** The node of this kind that begins exactly here. */
  private partAt(start: number, kind: number): Placed[] | null {
    const path: Placed[] = [{ node: this.root, start: 0 }];
    for (;;) {
      const { node, start: at } = path[path.length - 1];
      if (at === start && node.kind === kind) {
        return path;
      }
      let childAt = at;
      let next: Placed | undefined;
      for (const c of node.children ?? []) {
        if (childAt + c.width > start) {
          next = { node: c, start: childAt };
          break;
        }
        childAt += c.width;
      }
      if (!next?.node.children) {
        return null;
      }
      path.push(next);
    }
  }

  /** The path down to the smallest function, entry or property that holds the change well inside. */
  private partAround(start: number, end: number, unchanged = false): { path: Placed[]; context: Context } | null {
    const path: Placed[] = [{ node: this.root, start: 0 }];
    let best = 0;
    let context: Context = { section: '', isQuery: false, inEntry: false };
    let bestContext = context;
    for (;;) {
      const { node, start: at } = path[path.length - 1];
      let child: Green | undefined;
      let before: Green | undefined;
      let childAt = at;
      for (const c of node.children ?? []) {
        if (childAt + c.width > start) {
          child = c;
          break;
        }
        if (c.kind !== K.Whitespace) {
          before = c;
        }
        childAt += c.width;
      }
      if (!child?.children || childAt + child.width < end) {
        break;
      }
      // A trigger whose end is missing looked for it here, and took this brace for a comment.
      if (child.kind === K.Entry && before?.kind === K.Entry && before.hasProblem && !this.beginsNumbered(childAt)) {
        break;
      }
      path.push({ node: child, start: childAt });
      if (child.kind === K.ObjectDecl) {
        context = { ...context, isQuery: QUERY.test(this.text.slice(childAt, childAt + 40)) };
      }
      if (child.kind === K.Section || child.kind === K.ActionList) {
        const name = this.text.slice(childAt, childAt + child.children[0].width);
        context = { ...context, section: name, inEntry: false };
      }
      if (child.kind === K.Entry) {
        context = { ...context, inEntry: true };
      }
      // The first line says what the part is, and what stands before it may have looked at that line.
      const lineEnds = (to: number) => this.text.slice(childAt, to).search(/[\r\n]/) >= 0;
      const header = child.kind === K.Function ? parameters(child, childAt) : Number.POSITIVE_INFINITY;
      const behindFirstLine =
        unchanged ||
        (child.children[0].kind === K.Attribute
          ? start > header && lineEnds(header) // attributes belong to the declaration on the line below them
          : // `VAR` with a '{' on the next line looks like a section to the '}' before it, so what follows the word must stay.
            // What stands before an entry looks at its brace and the number behind it, and no further.
            child.kind === K.Entry && start > firstSemicolon(child, childAt)
            ? true
            : child.kind === K.VarSection
              ? /\S/.test(this.text.slice(childAt + child.children[0].width, start)) && lineEnds(start)
              : lineEnds(start) || start > header);
      const replaceable =
        child.kind === K.Function ||
        child.kind === K.EventHandler ||
        child.kind === K.Entry ||
        child.kind === K.Property ||
        child.kind === K.DocumentationTrigger ||
        (child.kind === K.VarSection && node.kind === K.Section);
      if (child.kind === K.Property && node.kind === K.Entry && node.hasProblem) {
        continue; // only the first problem of an entry is shown
      }
      if (replaceable && behindFirstLine && end < childAt + child.width) {
        best = path.length - 1;
        bestContext = context;
      }
      if (child.kind === K.Function || child.kind === K.EventHandler) {
        break;
      }
    }
    return best ? { path: path.slice(0, best + 1), context: bestContext } : null;
  }

  /** `{ 1 ;` at the start of its line: no trigger takes it for a comment. */
  private beginsNumbered(at: number) {
    return (
      /^\{[ \t]*\d+[ \t]*;/.test(this.text.slice(at, at + 40)) &&
      /[\r\n][ \t]*$/.test(this.text.slice(Math.max(0, at - 80), at))
    );
  }

  /**
   * Reads one part again and puts it in its place. Null when what follows it has changed too, and the tree is as it was;
   * undefined when that was seen too late, and only reading everything helps.
   * `typed` is the end of the new text, if there is any in it.
   */
  private readPart(
    { path, context }: { path: Placed[]; context: Context },
    delta: number,
    typed?: number,
  ): Read | null | undefined {
    const { node, start } = path[path.length - 1];
    const next = start + node.width + delta;
    // What follows on the same line may count only at the beginning of a line, and that has changed. Behind a property only a section or object does.
    if (
      typed !== undefined &&
      !/[\r\n]/.test(this.text.slice(typed, next)) &&
      (node.kind === K.Property ? HEADER : /^[ \t]*\S/).test(this.text.slice(next, next + 200))
    ) {
      return null;
    }
    const parser = new Parser(this.text, start);
    const fresh = parser.part(node.kind, context);
    const end = start + fresh.width;
    const siblings = path[path.length - 2].node.children!;
    const index = siblings.indexOf(node);
    if (fresh.kind !== node.kind || (fresh.spills !== node.spills && !declares(behind(siblings, index)))) {
      return null;
    }
    if (fresh.hasProblem !== node.hasProblem && leftOverBehind(siblings, index)) {
      return null;
    }
    for (const at of parser.far) {
      if (at <= start || at >= end) {
        return null; // it belongs to what follows
      }
    }
    if (end !== next) {
      // A comment that is opened or closed at the end takes the space behind the part, or gives it back.
      if (
        typed === undefined ||
        node.kind === K.Property ||
        node.kind === K.Section ||
        siblings[index + 1]?.width === 0
      ) {
        return null;
      }
      const space = siblings[index + 1]?.kind === K.Whitespace ? 1 : 0;
      const after = next + (space && siblings[index + 1].width);
      if (end > after || /[^\s\x00-\x1f]/.test(this.text.slice(Math.min(end, next), after))) {
        return null;
      }
      siblings.splice(index + 1, space, ...(end === after ? [] : [token(K.Whitespace, after - end)]));
    }
    siblings[index] = fresh;
    if (!this.refresh(path, start + node.width, delta)) {
      return undefined;
    }
    return { start, end: start + node.width, far: [...parser.far] };
  }

  /** After a change that ended at `from` in the old text. False if a problem beside one of the outer nodes comes or goes with it. */
  private refresh(path: Placed[], from: number, delta: number): boolean {
    for (let i = path.length - 2; i >= 0; i--) {
      const outer = path[i].node;
      const had = outer.hasProblem;
      // A problem of an outer node that lies behind the change moves with the text.
      for (const p of outer.problems ?? []) {
        if (path[i].start + p.at >= from) {
          p.at += delta;
        }
      }
      outer.refresh();
      derived.delete(outer);
      if (i && outer.hasProblem !== had) {
        const beside = path[i - 1].node.children!;
        if (leftOverBehind(beside, beside.indexOf(outer))) {
          return false;
        }
      }
    }
    return true;
  }

  /**
   * For a change between functions, or to where one begins or ends: reads from two functions earlier, because each looks at
   * the beginning of the next, until a function begins where one began before. From there on nothing can be different.
   */
  private readRun(start: number, end: number, delta: number): Read | null | undefined {
    const path: Placed[] = [{ node: this.root, start: 0 }];
    while (path[path.length - 1].node.kind !== K.Section) {
      let at = path[path.length - 1].start;
      let next: Placed | undefined;
      for (const c of path[path.length - 1].node.children ?? []) {
        if (at + c.width > start) {
          next = { node: c, start: at };
          break;
        }
        at += c.width;
      }
      if (!next?.node.children) {
        return null;
      }
      path.push(next);
    }
    const { node: section, start: sectionStart } = path[path.length - 1];
    const children = section.children!;
    const brace = children.findIndex((c) => c.kind === K.LBrace);
    if (brace < 0 || this.text.slice(sectionStart, sectionStart + children[0].width) !== 'CODE') {
      return null;
    }
    // The place behind the brace, or the second function before the change.
    let at = sectionStart;
    for (let i = 0; i <= brace; i++) {
      at += children[i].width;
    }
    if (start <= at) {
      return null;
    }
    let first = { index: brace + 1, start: at };
    let second = first;
    let i = brace + 1;
    for (; i < children.length && at < start; at += children[i++].width) {
      if (children[i].kind === K.Function) {
        first = second;
        second = { index: i, start: at };
      }
    }
    while (i < children.length && at <= end) {
      at += children[i++].width;
    }
    const parser = new Parser(this.text, first.start);
    const fresh = parser.run((now) => {
      while (i < children.length && (at + delta < now || !declares(children[i]))) {
        at += children[i++].width;
      }
      return i < children.length && at + delta === now;
    });
    // Whether an object has its documentation counts at the end of the section.
    if (!fresh || children.slice(first.index, i).some((c) => c.kind === K.DocumentationTrigger)) {
      return null;
    }
    for (const p of parser.far) {
      if (p >= at + delta) {
        return null;
      }
    }
    const from = first.start - sectionStart;
    const to = at - sectionStart;
    const had = section.problems ?? [];
    section.children!.splice(first.index, i - first.index, ...fresh.children!);
    section.problems = [
      ...had.filter((p) => p.at < from),
      ...(fresh.problems ?? []).map((p) => ({ ...p, at: p.at + from })),
      ...had.filter((p) => p.at >= to).map((p) => ({ ...p, at: p.at + delta })),
    ];
    if (!section.problems.length) {
      section.problems = null;
    }
    section.refresh();
    derived.delete(section);
    return this.refresh(path, at, delta) ? { start: first.start, end: at, far: [...parser.far] } : undefined;
  }

  /** All problems, in the order of the text. Parts without any are not visited. */
  problems(): (NodeProblem & { start: number })[] {
    const found: (NodeProblem & { start: number })[] = [];
    const stack: Placed[] = [{ node: this.root, start: 0 }];
    while (stack.length) {
      const { node, start } = stack.pop()!;
      if (!node.hasProblem) {
        continue;
      }
      for (const p of node.problems ?? []) {
        found.push({ ...p, start: start + p.at });
      }
      let at = start;
      for (const c of node.children ?? []) {
        if (c.hasProblem) {
          stack.push({ node: c, start: at });
        }
        at += c.width;
      }
    }
    return found.sort((a, b) => a.start - b.start);
  }

  /** Number of parts that were not understood (Q-COR-6). */
  gaps(): number {
    let n = 0;
    const stack = [this.root];
    while (stack.length) {
      const node = stack.pop()!;
      if (!node.hasGap) {
        continue;
      }
      if (node.kind === K.NotUnderstood) {
        n++;
      }
      for (const c of node.children ?? []) {
        if (c.hasGap) {
          stack.push(c);
        }
      }
    }
    return n;
  }

  /** The nodes around a position, from the file down to the token. */
  pathAt(offset: number): Placed[] {
    const path: Placed[] = [{ node: this.root, start: 0 }];
    for (;;) {
      const { node, start } = path[path.length - 1];
      let at = start;
      let next: Placed | undefined;
      let before: Placed | undefined;
      for (const c of node.children ?? []) {
        if (at > offset) {
          break;
        }
        if (c.width > 0) {
          if (at + c.width > offset) {
            next = { node: c, start: at };
            break;
          }
          if (at + c.width === offset) {
            before = { node: c, start: at };
          }
        }
        at += c.width;
      }
      // At the end of a word, the word is meant and not the space after it.
      if (
        before &&
        (!next ||
          next.node.kind <= K.BlockComment ||
          (!next.node.children && next.node.kind >= K.Plus && next.node.kind <= K.RBrace))
      ) {
        next = before;
      }
      if (!next) {
        return path;
      }
      path.push(next);
    }
  }
  /** Without local variables and statements: about what a file declares, for the index. Such a document must not be edited. */
  static declarations(text: string): CalDocument {
    const doc = Object.create(CalDocument.prototype) as CalDocument;
    const parser = new Parser(text);
    parser.declarationsOnly = true;
    doc.text = text;
    doc.root = parser.document();
    return doc;
  }
  slice(p: Placed) {
    return this.text.slice(p.start, p.start + p.node.width);
  }
}

/** What comes after a node, apart from space. */
function behind(siblings: Green[], index: number): Green | undefined {
  while (siblings[++index]?.kind === K.Whitespace) {}
  return siblings[index];
}
/** What was not understood behind a node is reported only when the node itself is in order. */
const leftOverBehind = (siblings: Green[], index: number) => behind(siblings, index)?.kind === K.NotUnderstood;
/** These begin with a word of their own, at which nothing is ever reported. */
const declares = (node?: Green) =>
  node !== undefined &&
  (node.kind === K.Function || node.kind === K.EventHandler || node.kind === K.DocumentationTrigger);

function firstSemicolon(entry: Green, at: number): number {
  for (const c of entry.children!) {
    at += c.width;
    if (c.kind === K.Semicolon) {
      return at;
    }
  }
  return Number.POSITIVE_INFINITY;
}
/** Where the parameters begin. Nothing outside a function looks further into its first line. */
function parameters(fn: Green, at: number): number {
  for (const c of fn.children!) {
    if (c.kind === K.Parameters) {
      return at;
    }
    at += c.width;
  }
  return Number.POSITIVE_INFINITY;
}

export function* childrenOf({ node, start }: Placed): Generator<Placed> {
  let at = start;
  for (const c of node.children ?? []) {
    yield { node: c, start: at };
    at += c.width;
  }
}
