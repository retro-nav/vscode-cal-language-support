import { type CalDocument, type Placed, childrenOf } from '../../document/document.ts';
import { endOf } from '../../document/place-queries.ts';
import { SyntaxKind, isTrivia } from '../../syntax/kinds.ts';

const ROUTINES = new Set<number>([SyntaxKind.Function, SyntaxKind.EventHandler, SyntaxKind.TriggerBody]);

/** A function or trigger. */
export interface Routine {
  place: Placed;
  /** Where the next thing stands, blanks and comments aside. */
  next: number;
  object: Placed;
  /** That holds the trigger. */
  property?: Placed;
}

/** All functions and triggers of a document, in order, so that finding one takes no time even among thousands. */
export class Routines {
  readonly all: readonly Routine[];

  constructor(doc: CalDocument) {
    const root = { node: doc.root, start: 0 };
    this.all = [...childrenOf(root)]
      .filter(({ node }) => node.kind === SyntaxKind.ObjectDecl)
      .flatMap((object) => [...routinesIn(object, { object, next: endOf(object) })]);
  }

  around(offset: number): Routine | undefined {
    let low = 0;
    let high = this.all.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (endOf(this.all[middle].place) <= offset) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    const found = this.all[low];
    return found && found.place.start <= offset ? found : undefined;
  }
}

function* routinesIn(outer: Placed, around: Omit<Routine, 'place'>): Generator<Routine> {
  for (const { place, next } of withNext(outer, around.next)) {
    const { kind, children } = place.node;
    if (ROUTINES.has(kind)) {
      yield { ...around, place, next };
    } else if (children) {
      yield* routinesIn(place, { ...around, next, ...(kind === SyntaxKind.Property && { property: place }) });
    }
  }
}

/** The children, each with the place of the next solid one; `behind` is what follows the last. */
export function withNext(outer: Placed, behind: number): { place: Placed; next: number }[] {
  const children = [...childrenOf(outer)];
  const found: { place: Placed; next: number }[] = [];
  let next = behind;
  for (const place of children.reverse()) {
    found.push({ place, next });
    if (place.node.width && !isTrivia(place.node.kind)) {
      next = place.start;
    }
  }
  return found.reverse();
}
