import type { Green, NodeProblem } from './green.ts';
import { K } from './kinds.ts';
import { type Context, Parser } from './structure.ts';

/** A node together with its place in the text. */
export interface Placed { node: Green; start: number }

export interface Edit { start: number; end: number; text: string }

/** Source text with its tree, kept up to date through edits. */
export class CalDocument {
  text: string;
  root: Green;
  /** Something unclosed was searched for through the whole file, so a part cannot be read alone. */
  private entangled: boolean;
  /** How the last change was read: useful to measure and to test. */
  lastParse: 'full' | 'part' = 'full';

  constructor(text: string) {
    this.text = text;
    const parser = new Parser(text);
    this.root = parser.document();
    this.entangled = parser.lookedFar;
  }

  edit({ start, end, text }: Edit) {
    const old = this.text;
    this.text = old.slice(0, start) + text + old.slice(end);
    const path = this.entangled ? null : this.partAround(start, end);
    if (path && this.readPart(path, text.length - (end - start))) { this.lastParse = 'part'; return; }
    this.lastParse = 'full';
    const parser = new Parser(this.text);
    this.root = parser.document();
    this.entangled = parser.lookedFar;
  }

  /** The path down to the smallest function, entry or property that holds the change well inside. */
  private partAround(start: number, end: number): { path: Placed[]; context: Context } | null {
    const path: Placed[] = [{ node: this.root, start: 0 }];
    let best = 0, context: Context = { section: '', isQuery: false, inEntry: false }, bestContext = context;
    for (;;) {
      const { node, start: at } = path[path.length - 1];
      let child: Green | undefined, childAt = at;
      for (const c of node.children ?? []) {
        if (childAt + c.width > start) { child = c; break; }
        childAt += c.width;
      }
      if (!child?.children || childAt + child.width < end) break;
      path.push({ node: child, start: childAt });
      if (child.kind === K.ObjectDecl) context = { ...context, isQuery: /^OBJECT[ \t]+\[?[ \t]*Query\b/i.test(this.text.slice(childAt, childAt + 40)) };
      if (child.kind === K.Section || child.kind === K.ActionList) {
        const name = this.text.slice(childAt, childAt + child.children[0].width);
        context = { ...context, section: name, inEntry: false };
      }
      if (child.kind === K.Entry) context = { ...context, inEntry: true };
      // The first line says what the part is, and what stands before it may have looked at that line.
      const behindFirstLine = this.text.slice(childAt, start).search(/[\r\n]/) >= 0 || (child.kind === K.Function && start > parameters(child, childAt));
      const replaceable = child.kind === K.Function || child.kind === K.EventHandler || child.kind === K.Entry || child.kind === K.Property
        || (child.kind === K.VarSection && node.kind === K.Section);
      if (child.kind === K.Property && node.kind === K.Entry && node.hasProblem) continue; // only the first problem of an entry is shown
      if (replaceable && behindFirstLine && end < childAt + child.width) { best = path.length - 1; bestContext = context; }
      if (child.kind === K.Function || child.kind === K.EventHandler) break;
    }
    return best ? { path: path.slice(0, best + 1), context: bestContext } : null;
  }

  private readPart({ path, context }: { path: Placed[]; context: Context }, delta: number): boolean {
    const { node, start } = path[path.length - 1];
    const parser = new Parser(this.text, start);
    const fresh = parser.part(node.kind, context);
    if (fresh.kind !== node.kind || fresh.width !== node.width + delta || parser.lookedFar) return false;
    const parent = path[path.length - 2].node;
    parent.children![parent.children!.indexOf(node)] = fresh;
    for (let i = path.length - 2; i >= 0; i--) {
      const outer = path[i].node;
      // A problem of an outer node that lies behind the change moves with the text.
      for (const p of outer.problems ?? []) if (path[i].start + p.at >= start + node.width) p.at += delta;
      outer.refresh();
    }
    return true;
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

/** Where the parameters begin. Nothing outside a function looks further into its first line. */
function parameters(fn: Green, at: number): number {
  for (const c of fn.children!) { if (c.kind === K.Parameters) return at; at += c.width; }
  return Number.POSITIVE_INFINITY;
}

export function* childrenOf({ node, start }: Placed): Generator<Placed> {
  let at = start;
  for (const c of node.children ?? []) { yield { node: c, start: at }; at += c.width; }
}
