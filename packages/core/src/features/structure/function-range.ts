import type { CalDocument } from '../../document/document.ts';
import { endOf, pathTo } from '../../document/place-queries.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import type { TextRange } from '../../text/text-range.ts';

/** From the name of a function to its end, without its attributes: those name an event, and do not call it (DCL-041). */
export function functionRange(doc: CalDocument, nameAt: number): TextRange | undefined {
  const routine = pathTo(doc, nameAt + 1).find(({ node }) => node.kind === SyntaxKind.Function);
  return routine && { start: nameAt, end: endOf(routine) };
}
