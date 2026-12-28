import type { Context } from '../parser/columns.ts';
import { SyntaxKind } from '../syntax/kinds.ts';
import { type Placed, childAt, childNodes, childrenOf, endOf, innermost, insideOf } from './tree.ts';

/** A node that can be read again alone: the path down to it, and what the parser must know about its surroundings. */
export interface Part {
  path: Placed[];
  context: Context;
}
export interface Span {
  start: number;
  end: number;
}

const QUERY_HEADER = /^OBJECT[ \t]+\[?[ \t]*Query\b/i;
const LONGEST_QUERY_START = 40;
const NUMBERED_ENTRY = /^\{[ \t]*\d+[ \t]*;/;
const LINE_START_BEFORE = /[\r\n][ \t]*$/;
const LINE_BREAK = /[\r\n]/;
/** How far around the brace of an entry its number and the start of its line are looked for. */
const BEHIND_BRACE = 40;
const BEFORE_BRACE = 80;

const REPLACEABLE = new Set<number>([
  SyntaxKind.Function,
  SyntaxKind.EventHandler,
  SyntaxKind.Entry,
  SyntaxKind.Property,
  SyntaxKind.DocumentationTrigger,
]);

const isQueryHeader = (text: string, start: number) =>
  QUERY_HEADER.test(text.slice(start, start + LONGEST_QUERY_START));
const firstChildText = (text: string, { node, start }: Placed) => text.slice(start, start + childNodes(node)[0].width);

/** The path down to the smallest function, entry or property that holds the change well inside. */
export function partAround(text: string, root: Placed, change: Span): Part | null {
  return findPart(text, root, change, (part) => leavesFirstLine(text, part, change.start));
}
/** The same around a place that did not change. */
export function partAt(text: string, root: Placed, at: number): Part | null {
  return findPart(text, root, { start: at, end: at }, () => true);
}

function findPart(text: string, root: Placed, change: Span, isSafe: (part: Placed) => boolean): Part | null {
  const path: Placed[] = [root];
  let context: Context = { section: '', isQuery: false, inEntry: false };
  let found: Part | null = null;
  for (;;) {
    const outer = innermost(path);
    const inner = childAt(outer, change.start);
    if (!inner?.node.children || endOf(inner) < change.end || mayBeCommentBefore(text, outer, inner)) {
      return found;
    }
    path.push(inner);
    context = contextInside(text, inner, context);
    if (isReplaceable(inner, outer) && change.end < endOf(inner) && isSafe(inner)) {
      found = { path: [...path], context };
    }
    if (inner.node.kind === SyntaxKind.Function || inner.node.kind === SyntaxKind.EventHandler) {
      return found;
    }
  }
}

function contextInside(text: string, place: Placed, outside: Context): Context {
  switch (place.node.kind) {
    case SyntaxKind.ObjectDecl:
      return { ...outside, isQuery: isQueryHeader(text, place.start) };
    case SyntaxKind.Section:
    case SyntaxKind.ActionList:
      return { ...outside, section: firstChildText(text, place), inEntry: false };
    case SyntaxKind.Entry:
      return { ...outside, inEntry: true };
    default:
      return outside;
  }
}

function isReplaceable({ node }: Placed, { node: outer }: Placed): boolean {
  if (node.kind === SyntaxKind.Property && outer.kind === SyntaxKind.Entry && outer.hasProblem) {
    return false; // only the first problem of an entry is shown
  }
  return REPLACEABLE.has(node.kind) || (node.kind === SyntaxKind.VarSection && outer.kind === SyntaxKind.Section);
}

/** A trigger whose end is missing looked for it here, and took the brace of this entry for a comment. */
function mayBeCommentBefore(text: string, outer: Placed, inner: Placed): boolean {
  if (inner.node.kind !== SyntaxKind.Entry) {
    return false;
  }
  const siblings = childNodes(outer.node);
  const before = siblings
    .slice(0, siblings.indexOf(inner.node))
    .findLast((node) => node.kind !== SyntaxKind.Whitespace);
  return before?.kind === SyntaxKind.Entry && before.hasProblem && !beginsNumbered(text, inner.start);
}
/** `{ 1 ;` at the start of its line: no trigger takes it for a comment. */
function beginsNumbered(text: string, at: number): boolean {
  return (
    NUMBERED_ENTRY.test(text.slice(at, at + BEHIND_BRACE)) &&
    LINE_START_BEFORE.test(text.slice(Math.max(0, at - BEFORE_BRACE), at))
  );
}

/** The first line says what the part is, and what stands before it may have looked at that line. */
function leavesFirstLine(text: string, part: Placed, start: number): boolean {
  const holdsLineEnd = (to: number) => LINE_BREAK.test(text.slice(part.start, to));
  const [first] = childNodes(part.node);
  if (first.kind === SyntaxKind.Attribute) {
    // attributes belong to the declaration on the line below them
    const parameters = parametersStart(part);
    return start > parameters && holdsLineEnd(parameters);
  }
  switch (part.node.kind) {
    case SyntaxKind.Entry:
      // What stands before an entry looks at its brace and the number behind it, and no further.
      return start > firstColumnEnd(part) || holdsLineEnd(start);
    case SyntaxKind.VarSection:
      // `VAR` with a '{' on the next line looks like a section to the '}' before it, so what follows the word must stay.
      return /\S/.test(text.slice(part.start + first.width, start)) && holdsLineEnd(start);
    default:
      return start > parametersStart(part) || holdsLineEnd(start);
  }
}
function firstColumnEnd(entry: Placed): number {
  for (const child of childrenOf(entry)) {
    if (child.node.kind === SyntaxKind.Semicolon) {
      return endOf(child);
    }
  }
  return Number.POSITIVE_INFINITY;
}
/** Nothing outside a function looks further into its first line than this. Infinity for anything else. */
function parametersStart(part: Placed): number {
  if (part.node.kind === SyntaxKind.Function) {
    for (const child of childrenOf(part)) {
      if (child.node.kind === SyntaxKind.Parameters) {
        return child.start;
      }
    }
  }
  return Number.POSITIVE_INFINITY;
}

/**
 * The section that holds the change behind its brace, unless it is code or a layout.
 * For changes to the first line of an entry or property.
 */
export function sectionAround(text: string, root: Placed, change: Span): Part | null {
  const path: Placed[] = [root];
  let context: Context | null = null;
  let isQuery = false;
  for (;;) {
    const inner = childAt(innermost(path), change.start);
    if (!inner || change.end >= endOf(inner)) {
      break;
    }
    if (inner.node.kind === SyntaxKind.ObjectDecl) {
      isQuery = isQueryHeader(text, inner.start);
    } else if (inner.node.kind === SyntaxKind.Section && canBeReadAlone(text, inner, change.start)) {
      context = { section: firstChildText(text, inner), isQuery, inEntry: false };
    } else {
      break;
    }
    path.push(inner);
  }
  return context && { path, context };
}
function canBeReadAlone(text: string, section: Placed, changeStart: number): boolean {
  const inside = insideOf(section);
  return (
    inside !== undefined &&
    changeStart >= inside.start &&
    firstChildText(text, section) !== 'CODE' &&
    !childNodes(section.node).some((child) => child.kind === SyntaxKind.Raw || child.kind === SyntaxKind.OpaqueBlock)
  );
}

/** The path to the CODE section that holds this place inside its braces, with the place behind the brace. */
export function codeSectionAround(text: string, root: Placed, at: number) {
  const path: Placed[] = [root];
  let place = root;
  while (place.node.kind !== SyntaxKind.Section) {
    const inner = childAt(place, at);
    if (!inner?.node.children) {
      return null;
    }
    place = inner;
    path.push(place);
  }
  const inside = insideOf(place);
  return inside && at > inside.start && firstChildText(text, place) === 'CODE' ? { path, inside } : null;
}

/** The path to the node of this kind that begins exactly here. */
export function pathToStart(root: Placed, start: number, kind: number): Placed[] | null {
  const path: Placed[] = [root];
  let place = root;
  while (place.start !== start || place.node.kind !== kind) {
    const inner = childAt(place, start);
    if (!inner?.node.children) {
      return null;
    }
    place = inner;
    path.push(place);
  }
  return path;
}
