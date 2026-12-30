import type { Green } from '../syntax/green.ts';
import { SyntaxKind } from '../syntax/kinds.ts';

/** A node together with its place in the text. */
export interface Placed {
  node: Green;
  start: number;
}

export const endOf = ({ node, start }: Placed) => start + node.width;

/** An array and no generator: checks go through every node many times, and this makes them a good deal faster. */
export function childrenOf({ node, start }: Placed): Placed[] {
  const placed: Placed[] = [];
  let at = start;
  for (const child of node.children ?? []) {
    placed.push({ node: child, start: at });
    at += child.width;
  }
  return placed;
}

/** The child that holds the character at `offset`, or the next one behind it. */
export function childAt({ node, start }: Placed, offset: number): Placed | undefined {
  let at = start;
  for (const child of node.children ?? []) {
    if (at + child.width > offset) {
      return { node: child, start: at };
    }
    at += child.width;
  }
  return undefined;
}

/** The last element of a path from the root down. */
export function innermost(path: readonly Placed[]): Placed {
  const last = path.at(-1);
  if (!last) {
    throw new Error('A path holds at least the root');
  }
  return last;
}

export function childNodes(node: Green): Green[] {
  if (!node.children) {
    throw new Error('A token has no children');
  }
  return node.children;
}

/** What comes after a node, apart from space. */
function nodeBehind(siblings: readonly Green[], index: number): Green | undefined {
  let next = index + 1;
  while (siblings[next]?.kind === SyntaxKind.Whitespace) {
    next++;
  }
  return siblings[next];
}
/** What was not understood behind a node is reported only when the node itself is in order. */
export const isGapBehind = (siblings: readonly Green[], index: number) =>
  nodeBehind(siblings, index)?.kind === SyntaxKind.NotUnderstood;

/** These begin with a word of their own, at which nothing is ever reported. */
export const isDeclaration = (node: Green) =>
  node.kind === SyntaxKind.Function ||
  node.kind === SyntaxKind.EventHandler ||
  node.kind === SyntaxKind.DocumentationTrigger;

export function isDeclarationBehind(siblings: readonly Green[], index: number): boolean {
  const next = nodeBehind(siblings, index);
  return next !== undefined && isDeclaration(next);
}

/** Where a section's content begins, by place and as an index among its children. Undefined without a brace. */
export function insideOf({ node, start }: Placed): { index: number; start: number } | undefined {
  let at = start;
  for (const [index, child] of childNodes(node).entries()) {
    at += child.width;
    if (child.kind === SyntaxKind.LBrace) {
      return { index: index + 1, start: at };
    }
  }
  return undefined;
}
