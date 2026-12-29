import { type CalDocument, type Placed, childrenOf } from '../../document/document.ts';
import { endOf, firstOfKind, propertyParts } from '../../document/place-queries.ts';
import { foldCase } from '../../platform/platform.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';

/** The value of a property of the object itself, as it is written, such as `Subtype` or `Version List`; undefined when it has none. */
export function objectProperty(doc: CalDocument, object: Placed, wanted: string): string | undefined {
  for (const section of childrenOf(object)) {
    if (section.node.kind !== SyntaxKind.Section) {
      continue;
    }
    for (const property of childrenOf(section)) {
      if (property.node.kind !== SyntaxKind.Property) {
        continue;
      }
      const { name, content } = propertyParts(property);
      if (content && foldCase(doc.slice(name)) === foldCase(wanted)) {
        return doc.text.slice(content.start, endOf(property)).replace(/[\s;\]]+$/, '');
      }
    }
  }
  return undefined;
}

export function objectNumber(doc: CalDocument, object: Placed): number | undefined {
  const header = firstOfKind(object, SyntaxKind.ObjectHeader);
  const number = header && /^OBJECT\s+\[?\s*\w+\s+(\d+)/i.exec(doc.slice(header))?.[1];
  return number === undefined ? undefined : Number(number);
}
