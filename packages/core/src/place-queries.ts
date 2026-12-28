import { type Placed, childrenOf } from './document.ts';
import { K, isTrivia } from './kinds.ts';

export const isName = ({ node }: Placed) => node.kind === K.Ident || node.kind === K.QuotedIdent;

export const endOf = ({ start, node }: Placed) => start + node.width;

/** Its two ends count as well, because a cursor stands between characters. */
export const touches = (place: Placed, start: number, end: number) => place.start <= end && endOf(place) >= start;

export function* childrenOfKind(parent: Placed, kind: number): Generator<Placed> {
  for (const child of childrenOf(parent)) {
    if (child.node.kind === kind) {
      yield child;
    }
  }
}

export function firstOfKind(parent: Placed, kind: number): Placed | undefined {
  for (const child of childrenOf(parent)) {
    if (child.node.kind === kind) {
      return child;
    }
  }
  return undefined;
}

/** The name of a property and the first element of its value; a bracket only wraps the value (FMT-031). */
export function propertyParts(property: Placed): { name: Placed; content: Placed | undefined } {
  const [name, , ...value] = childrenOf(property);
  return { name, content: value.find(({ node }) => !isTrivia(node.kind) && node.kind !== K.LBracket) };
}
