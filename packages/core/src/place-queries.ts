import { type Placed, childrenOf } from './document.ts';
import { SyntaxKind, isTrivia } from './kinds.ts';

export const isName = ({ node }: Placed) => node.kind === SyntaxKind.Ident || node.kind === SyntaxKind.QuotedIdent;

export const endOf = ({ start, node }: Placed) => start + node.width;

/** Is the character at `offset` part of this place? */
export const covers = (place: Placed, offset: number) => place.start <= offset && offset < endOf(place);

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
  for (const child of childrenOf(parent)) {
    if (child.node.kind === kind) {
      return child;
    }
  }
  return undefined;
}

/** The children without blanks and comments. */
export const solidChildrenOf = (parent: Placed): Placed[] =>
  [...childrenOf(parent)].filter(({ node }) => !isTrivia(node.kind));

/** The name of a property and the first element of its value; a bracket only wraps the value (FMT-031). */
export function propertyParts(property: Placed): { name: Placed; content: Placed | undefined } {
  const [name, , ...value] = childrenOf(property);
  return { name, content: value.find(({ node }) => !isTrivia(node.kind) && node.kind !== SyntaxKind.LBracket) };
}
