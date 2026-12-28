import { type Placed, childrenOf } from './document.ts';
import { isTrivia } from './kinds.ts';

export const endOf = (place: Placed): number => place.start + place.node.width;

/** Is the character at `offset` part of this place? */
export const covers = (place: Placed, offset: number): boolean => place.start <= offset && offset < endOf(place);

export const childrenOfKind = (place: Placed, kind: number): Placed[] =>
  [...childrenOf(place)].filter((child) => child.node.kind === kind);

export function firstOfKind(place: Placed, kind: number): Placed | undefined {
  for (const child of childrenOf(place)) {
    if (child.node.kind === kind) {
      return child;
    }
  }
  return undefined;
}

/** The children without blanks and comments. */
export const solidChildrenOf = (place: Placed): Placed[] =>
  [...childrenOf(place)].filter((child) => !isTrivia(child.node.kind));
