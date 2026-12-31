import { attributeParts } from '../../declarations/attributes.ts';
import { foldCase } from '../../text/fold-case.ts';
import { type CalDocument, type Placed, childrenOf } from '../../document/document.ts';
import { childrenOfKind, endOf, itemAround } from '../../document/place-queries.ts';
import { SyntaxKind, isRoutine, isTrivia } from '../../syntax/kinds.ts';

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
  readonly objects: readonly Placed[];

  constructor(doc: CalDocument) {
    this.objects = childrenOfKind({ node: doc.root, start: 0 }, SyntaxKind.ObjectDecl);
    this.all = this.objects.flatMap((object) => [...routinesIn(object, { object, next: endOf(object) })]);
  }

  around(offset: number): Routine | undefined {
    return itemAround(this.all, offset, ({ place }) => place);
  }

  objectAround(offset: number): Placed | undefined {
    return itemAround(this.objects, offset, (object) => object);
  }
}

function* routinesIn(outer: Placed, around: Omit<Routine, 'place'>): Generator<Routine> {
  for (const { place, next } of withNext(outer, around.next)) {
    const { kind, children } = place.node;
    if (isRoutine(kind)) {
      yield { ...around, place, next };
    } else if (children) {
      yield* routinesIn(place, { ...around, next, ...(kind === SyntaxKind.Property && { property: place }) });
    }
  }
}

/** The children, each with the place of the next solid one; `behind` is what follows the last. */
export function withNext(outer: Placed, behind: number): { place: Placed; next: number }[] {
  const children = childrenOf(outer);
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

/** The names of its attributes, in lower case. */
export const attributesOf = (doc: CalDocument, place: Placed): string[] =>
  childrenOfKind(place, SyntaxKind.Attribute).map((attribute) => foldCase(attributeParts(doc, attribute).name));
