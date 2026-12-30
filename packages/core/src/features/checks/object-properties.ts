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

const HEADER = /^OBJECT\s+\[?\s*(?<type>\w+)\s+(?<id>\d+)/i;

/** What the first line of an object says, as far as it can be read. */
export function objectIdentity(doc: CalDocument, object: Placed): { type?: string; id?: number } {
  const header = firstOfKind(object, SyntaxKind.ObjectHeader);
  const { type, id } = (header && HEADER.exec(doc.slice(header))?.groups) ?? {};
  return { type, id: id === undefined ? undefined : Number(id) };
}

export const objectNumber = (doc: CalDocument, object: Placed): number | undefined => objectIdentity(doc, object).id;
