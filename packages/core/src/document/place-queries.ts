import { type CalDocument, type Placed, childrenOf } from './document.ts';
import { endOf } from './tree.ts';
import { SyntaxKind, isTrivia } from '../syntax/kinds.ts';

export const isName = ({ node }: Placed) => node.kind === SyntaxKind.Ident || node.kind === SyntaxKind.QuotedIdent;

export { endOf };

/** Is the character at `offset` part of this place? */
export const covers = (place: Placed, offset: number) => place.start <= offset && offset < endOf(place);

/** The one of these items, in the order of the text, whose place holds the character at `offset`; quick even among thousands. */
export function itemAround<T>(items: readonly T[], offset: number, placeOf: (item: T) => Placed): T | undefined {
  let low = 0;
  let high = items.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (endOf(placeOf(items[middle])) <= offset) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  const found = items[low];
  return found !== undefined && placeOf(found).start <= offset ? found : undefined;
}

/** Its two ends count as well, because a cursor stands between characters. */
export const touches = (place: Placed, start: number, end: number) => place.start <= end && endOf(place) >= start;

export function* eachOfKind(parent: Placed, kind: number): Generator<Placed> {
  for (const child of childrenOf(parent)) {
    if (child.node.kind === kind) {
      yield child;
    }
  }
}

export const childrenOfKind = (parent: Placed, kind: number): Placed[] => [...eachOfKind(parent, kind)];

export function firstOfKind(parent: Placed, kind: number): Placed | undefined {
  let at = parent.start;
  for (const child of parent.node.children ?? []) {
    if (child.kind === kind) {
      return { node: child, start: at };
    }
    at += child.width;
  }
  return undefined;
}

/** The children without blanks and comments. */
export function solidChildrenOf({ node, start }: Placed): Placed[] {
  const solid: Placed[] = [];
  let at = start;
  for (const child of node.children ?? []) {
    if (!isTrivia(child.kind)) {
      solid.push({ node: child, start: at });
    }
    at += child.width;
  }
  return solid;
}

/** The name of a property and the first element of its value; a bracket only wraps the value (FMT-031). */
export function propertyParts(property: Placed): { name: Placed; content: Placed | undefined } {
  const [name, , ...value] = childrenOf(property);
  return { name, content: value.find(({ node }) => !isTrivia(node.kind) && node.kind !== SyntaxKind.LBracket) };
}

/** From the whole text down to the character before the cursor. */
export function pathTo(doc: CalDocument, offset: number): Placed[] {
  const path: Placed[] = [];
  let inner: Placed | undefined = { node: doc.root, start: 0 };
  while (inner) {
    path.push(inner);
    inner = childBefore(inner, offset);
  }
  return path;
}

function childBefore(place: Placed, offset: number): Placed | undefined {
  for (const child of childrenOf(place)) {
    if (child.start < offset && endOf(child) >= offset) {
      return child;
    }
  }
  return undefined;
}

/** How many indexes stand in the brackets of `A[1,2]`. */
export const indexesIn = ({ node }: Placed): number =>
  1 + (node.children ?? []).filter(({ kind }) => kind === SyntaxKind.Comma).length;

/** The second word of `OBJECT Table 18 Customer`. */
export function objectType(doc: CalDocument, object: Placed): string {
  const header = firstOfKind(object, SyntaxKind.ObjectHeader);
  const type = header && childrenOfKind(header, SyntaxKind.Word)[1];
  return type ? doc.slice(type) : '';
}
