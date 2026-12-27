import { type Green, type NodeProblem, token } from './green.ts';
import { K } from './kinds.ts';
import { type Context, Parser } from './structure.ts';

/** A node together with its place in the text. */
export interface Placed { node: Green; start: number }

export interface Edit { start: number; end: number; text: string }

/** With more unclosed places than this, reading everything is simpler than checking each of them. */
const MAX_FAR = 8;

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

  edit({ start, end, text }: Edit) {
    const old = this.text, delta = text.length - (end - start);
    const part = this.far.length > MAX_FAR ? null : this.partAround(start, end);
    // Everything that far places need is looked up before the text changes.
    const inside = (p: { path: Placed[] }, at: number) => { const { node, start: from } = p.path[p.path.length - 1]; return at > from && at < from + node.width; };
    const others = part ? this.far.filter(at => !inside(part, at)).map(at => (at >= start && at < end ? null : this.partAround(at, at, true))) : [];
    this.text = old.slice(0, start) + text + old.slice(end);
    if (!part || others.includes(null)) { this.readAll(); return; }
    const { node, start: from } = part.path[part.path.length - 1];
    // What follows on the same line may count only at the beginning of a line, and that has changed.
    if (node.kind !== K.Property && /^[^\r\n]*$/.test(this.text.slice(start + text.length, from + node.width + delta)) && /^[ \t]*[^\s]/.test(this.text.slice(from + node.width + delta, from + node.width + delta + 200))) { this.readAll(); return; }
    const far = this.readPart(part, delta);
    if (!far) { this.readAll(); return; }
    const done = new Set<number>();
    for (const other of others) {
      const last = other!.path[other!.path.length - 1];
      if (done.has(last.start)) continue;
      done.add(last.start);
      // Nothing before the edited part has moved; everything behind it has, by the same distance.
      const again = this.partAt(last.start > from ? last.start + delta : last.start, last.node.kind);
      const found = again && this.readPart({ path: again, context: other!.context }, 0, true);
      if (!found) { this.readAll(); return; }
      far.push(...found);
    }
    this.far = far;
    this.lastParse = 'part';
  }

  /** The node of this kind that begins exactly here. */
  private partAt(start: number, kind: number): Placed[] | null {
    const path: Placed[] = [{ node: this.root, start: 0 }];
    for (;;) {
      const { node, start: at } = path[path.length - 1];
      if (at === start && node.kind === kind) return path;
      let childAt = at, next: Placed | undefined;
      for (const c of node.children ?? []) { if (childAt + c.width > start) { next = { node: c, start: childAt }; break; } childAt += c.width; }
      if (!next?.node.children) return null;
      path.push(next);
    }
  }

  /** The path down to the smallest function, entry or property that holds the change well inside. */
  private partAround(start: number, end: number, unchanged = false): { path: Placed[]; context: Context } | null {
    const path: Placed[] = [{ node: this.root, start: 0 }];
    let best = 0, context: Context = { section: '', isQuery: false, inEntry: false }, bestContext = context;
    for (;;) {
      const { node, start: at } = path[path.length - 1];
      let child: Green | undefined, before: Green | undefined, childAt = at;
      for (const c of node.children ?? []) {
        if (childAt + c.width > start) { child = c; break; }
        if (c.kind !== K.Whitespace) before = c;
        childAt += c.width;
      }
      if (!child?.children || childAt + child.width < end) break;
      // A trigger whose end is missing looked for it here, and took this brace for a comment.
      if (child.kind === K.Entry && before?.kind === K.Entry && before.hasProblem && !this.beginsNumbered(childAt)) break;
      path.push({ node: child, start: childAt });
      if (child.kind === K.ObjectDecl) context = { ...context, isQuery: /^OBJECT[ \t]+\[?[ \t]*Query\b/i.test(this.text.slice(childAt, childAt + 40)) };
      if (child.kind === K.Section || child.kind === K.ActionList) {
        const name = this.text.slice(childAt, childAt + child.children[0].width);
        context = { ...context, section: name, inEntry: false };
      }
      if (child.kind === K.Entry) context = { ...context, inEntry: true };
      // The first line says what the part is, and what stands before it may have looked at that line.
      const lineEnds = (to: number) => this.text.slice(childAt, to).search(/[\r\n]/) >= 0;
      const header = child.kind === K.Function ? parameters(child, childAt) : Number.POSITIVE_INFINITY;
      const behindFirstLine = unchanged || (child.children[0].kind === K.Attribute
        ? start > header && lineEnds(header) // attributes belong to the declaration on the line below them
        : lineEnds(start) || start > header);
      const replaceable = child.kind === K.Function || child.kind === K.EventHandler || child.kind === K.Entry || child.kind === K.Property
        || (child.kind === K.VarSection && node.kind === K.Section);
      if (child.kind === K.Property && node.kind === K.Entry && node.hasProblem) continue; // only the first problem of an entry is shown
      if (replaceable && behindFirstLine && end < childAt + child.width) { best = path.length - 1; bestContext = context; }
      if (child.kind === K.Function || child.kind === K.EventHandler) break;
    }
    return best ? { path: path.slice(0, best + 1), context: bestContext } : null;
  }

  /** `{ 1 ;` at the start of its line: no trigger takes it for a comment. */
  private beginsNumbered(at: number) {
    return /^\{[ \t]*\d+[ \t]*;/.test(this.text.slice(at, at + 40)) && /[\r\n][ \t]*$/.test(this.text.slice(Math.max(0, at - 80), at));
  }

  /** Reads one part again and puts it in its place. Returns its far places, or null when what follows it has changed too. */
  private readPart({ path, context }: { path: Placed[]; context: Context }, delta: number, same = false): number[] | null {
    const { node, start } = path[path.length - 1];
    const parser = new Parser(this.text, start);
    const fresh = parser.part(node.kind, context);
    const end = start + fresh.width;
    const siblings = path[path.length - 2].node.children!, index = siblings.indexOf(node);
    if (fresh.kind !== node.kind || (fresh.spills !== node.spills && !declares(behind(siblings, index)))) return null;
    if (fresh.width !== node.width + delta) {
      // A comment that is opened or closed at the end takes the space behind the part, or gives it back.
      if (same || node.kind === K.Property || siblings[index + 1]?.width === 0) return null;
      const space = siblings[index + 1]?.kind === K.Whitespace ? 1 : 0;
      const next = start + node.width + delta + (space && siblings[index + 1].width);
      if (end > next || /[^\s\x00-\x1f]/.test(this.text.slice(Math.min(end, start + node.width + delta), next))) return null;
      siblings.splice(index + 1, space, ...(end === next ? [] : [token(K.Whitespace, next - end)]));
    }
    for (const at of parser.far) if (at <= start || at >= end) return null; // it belongs to what follows
    siblings[index] = fresh;
    if (fresh.hasProblem !== node.hasProblem && leftOverBehind(siblings, index)) return null;
    for (let i = path.length - 2; i >= 0; i--) {
      const outer = path[i].node, had = outer.hasProblem;
      // A problem of an outer node that lies behind the change moves with the text.
      for (const p of outer.problems ?? []) if (path[i].start + p.at >= start + node.width) p.at += delta;
      outer.refresh();
      if (i && outer.hasProblem !== had && leftOverBehind(path[i - 1].node.children!, path[i - 1].node.children!.indexOf(outer))) return null;
    }
    return [...parser.far];
  }

  /** All problems, in the order of the text. Parts without any are not visited. */
  problems(): (NodeProblem & { start: number })[] {
    const found: (NodeProblem & { start: number })[] = [];
    const stack: Placed[] = [{ node: this.root, start: 0 }];
    while (stack.length) {
      const { node, start } = stack.pop()!;
      if (!node.hasProblem) continue;
      for (const p of node.problems ?? []) found.push({ ...p, start: start + p.at });
      let at = start;
      for (const c of node.children ?? []) { if (c.hasProblem) stack.push({ node: c, start: at }); at += c.width; }
    }
    return found.sort((a, b) => a.start - b.start);
  }

  /** Number of parts that were not understood (Q-COR-6). */
  gaps(): number {
    let n = 0;
    const stack = [this.root];
    while (stack.length) {
      const node = stack.pop()!;
      if (!node.hasGap) continue;
      if (node.kind === K.NotUnderstood) n++;
      for (const c of node.children ?? []) if (c.hasGap) stack.push(c);
    }
    return n;
  }

  /** The nodes around a position, from the file down to the token. */
  pathAt(offset: number): Placed[] {
    const path: Placed[] = [{ node: this.root, start: 0 }];
    for (;;) {
      const { node, start } = path[path.length - 1];
      let at = start, next: Placed | undefined, before: Placed | undefined;
      for (const c of node.children ?? []) {
        if (at > offset) break;
        if (c.width > 0) {
          if (at + c.width > offset) { next = { node: c, start: at }; break; }
          if (at + c.width === offset) before = { node: c, start: at };
        }
        at += c.width;
      }
      // At the end of a word, the word is meant and not the space after it.
      if (before && (!next || (next.node.kind <= K.BlockComment || (!next.node.children && next.node.kind >= K.Plus && next.node.kind <= K.RBrace)))) next = before;
      if (!next) return path;
      path.push(next);
    }
  }
  slice(p: Placed) { return this.text.slice(p.start, p.start + p.node.width); }
}

/** What comes after a node, apart from space. */
function behind(siblings: Green[], index: number): Green | undefined {
  while (siblings[++index]?.kind === K.Whitespace);
  return siblings[index];
}
/** What was not understood behind a node is reported only when the node itself is in order. */
const leftOverBehind = (siblings: Green[], index: number) => behind(siblings, index)?.kind === K.NotUnderstood;
/** These begin with a word of their own, at which nothing is ever reported. */
const declares = (node?: Green) => node !== undefined && (node.kind === K.Function || node.kind === K.EventHandler || node.kind === K.DocumentationTrigger);

/** Where the parameters begin. Nothing outside a function looks further into its first line. */
function parameters(fn: Green, at: number): number {
  for (const c of fn.children!) { if (c.kind === K.Parameters) return at; at += c.width; }
  return Number.POSITIVE_INFINITY;
}

export function* childrenOf({ node, start }: Placed): Generator<Placed> {
  let at = start;
  for (const c of node.children ?? []) { yield { node: c, start: at }; at += c.width; }
}
