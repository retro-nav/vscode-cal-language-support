import { type CalDocument, childrenOf } from '../../document/document.ts';
import { firstOfKind } from '../../document/place-queries.ts';
import { SyntaxKind, isTrivia } from '../../syntax/kinds.ts';

/** False when a header is damaged or something stands outside of the objects: then an object that nobody finds may still be there. */
export function hasSoundHeaders(doc: CalDocument): boolean {
  return [...childrenOf({ node: doc.root, start: 0 })]
    .filter(({ node }) => node.width > 0 && !isTrivia(node.kind))
    .every((place) => {
      const header = place.node.kind === SyntaxKind.ObjectDecl && firstOfKind(place, SyntaxKind.ObjectHeader);
      return header && !header.node.hasProblem;
    });
}
