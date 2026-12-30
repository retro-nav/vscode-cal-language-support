import { SyntaxKind } from '../syntax/kinds.ts';
import { type CalDocument, type Placed, childrenOf } from './document.ts';
import { firstOfKind } from './place-queries.ts';

const HOLDS_ENTRIES = new Set<number>([SyntaxKind.ObjectDecl, SyntaxKind.Section, SyntaxKind.Entry]);

/** Every field and control, and whether it is a field of a table. */
export function* entriesIn(doc: CalDocument, outer: Placed): Generator<{ entry: Placed; isField: boolean }> {
  const name = outer.node.kind === SyntaxKind.Section && firstOfKind(outer, SyntaxKind.SectionName);
  const isField = !!name && doc.slice(name) === 'FIELDS';
  for (const child of childrenOf(outer)) {
    if (child.node.kind === SyntaxKind.Entry) {
      yield { entry: child, isField };
    }
    if (HOLDS_ENTRIES.has(child.node.kind)) {
      yield* entriesIn(doc, child);
    }
  }
}
