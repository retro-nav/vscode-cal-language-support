import { type CalDocument, type Placed, childrenOf } from '../../document/document.ts';
import { isName } from '../../document/place-queries.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';

/** The names in the head of a function; an event handler has two, that of the variable and that of the event. */
export function namesInHead(routine: Placed): Placed[] {
  const children = childrenOf(routine);
  const parameters = children.findIndex(({ node }) => node.kind === SyntaxKind.Parameters);
  return children.slice(0, parameters < 0 ? undefined : parameters).filter(isName);
}

/** `Post`, or `Timer::Elapsed` */
export const routineName = (doc: CalDocument, routine: Placed): string =>
  namesInHead(routine)
    .map((name) => unquoted(doc.slice(name)))
    .join('::');

const unquoted = (text: string) => (text.startsWith('"') ? text.replace(/^"|"$/g, '') : text);
