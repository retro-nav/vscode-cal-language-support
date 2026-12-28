import { type CalDocument, type Placed, childrenOf } from '../document/document.ts';
import { SyntaxKind } from '../syntax/kinds.ts';

export interface AttributeParts {
  name: string;
  arguments: { place: Placed; text: string }[];
}

/** The name of an attribute and its arguments, by position; one that is empty has no text (DCL-030). */
export function attributeParts(doc: CalDocument, attribute: Placed): AttributeParts {
  const parts: AttributeParts = { name: '', arguments: [] };
  for (const child of childrenOf(attribute)) {
    if (child.node.kind === SyntaxKind.AttributeArgument) {
      parts.arguments.push({ place: child, text: doc.slice(child).trim() });
    } else if (child.node.kind === SyntaxKind.Ident) {
      parts.name ||= doc.slice(child);
    }
  }
  return parts;
}
