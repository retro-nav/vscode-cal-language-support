import { type CalDocument, type Placed, childrenOf } from '../../document/document.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import { LAYOUT_SECTIONS } from '../../parser/structure.ts';
import { unquoted } from '../../declarations/names.ts';
import { eachOfKind, firstOfKind, propertyParts } from '../../document/place-queries.ts';
import { foldCase } from '../../text/fold-case.ts';
import type { Type } from '../../platform/types.ts';

/** One entry of a list: its positional columns (FMT-041), and the first element of each property's value. */
export interface ObjectEntry {
  columns: string[];
  places: (Placed | undefined)[];
  properties: Map<string, Placed>;
}

export function sectionName(doc: CalDocument, section: Placed): string {
  const name = firstOfKind(section, SyntaxKind.SectionName);
  return name ? doc.slice(name) : '';
}

/** Images of layouts, which can name columns and labels, but nothing that is declared in code (OBJ-034). */
export const isLayout = (doc: CalDocument, section: Placed) =>
  section.node.kind === SyntaxKind.Section && LAYOUT_SECTIONS.has(sectionName(doc, section));

export function sectionsOf(doc: CalDocument, object: Placed): Map<string, Placed> {
  const sections = new Map<string, Placed>();
  for (const section of eachOfKind(object, SyntaxKind.Section)) {
    sections.set(sectionName(doc, section), section);
  }
  return sections;
}

export function* entriesOf(section: Placed | undefined): Generator<Placed> {
  if (section) {
    yield* eachOfKind(section, SyntaxKind.Entry);
  }
}

export function propertyOf(doc: CalDocument, section: Placed | undefined, wanted: string): Placed | undefined {
  if (section) {
    for (const property of eachOfKind(section, SyntaxKind.Property)) {
      const { name, content } = propertyParts(property);
      if (doc.slice(name) === wanted) {
        return content;
      }
    }
  }
  return undefined;
}

export function readEntry(doc: CalDocument, place: Placed): ObjectEntry {
  const entry: ObjectEntry = { columns: [], places: [], properties: new Map() };
  let column: Placed | undefined;
  for (const child of childrenOf(place)) {
    switch (child.node.kind) {
      case SyntaxKind.Column:
      case SyntaxKind.Missing:
        column = child;
        break;
      case SyntaxKind.Semicolon:
      case SyntaxKind.RBrace:
        entry.columns.push(column ? doc.slice(column) : '');
        entry.places.push(column);
        column = undefined;
        break;
      case SyntaxKind.Property: {
        const { name, content } = propertyParts(child);
        if (content) {
          entry.properties.set(doc.slice(name), content);
        }
        break;
      }
    }
  }
  return entry;
}

/** `Yes`; everything else, also nothing, is `No`. */
export const isYes = (doc: CalDocument, value: Placed | undefined) =>
  value !== undefined && foldCase(doc.slice(value)) === 'yes';

/** The number in `Table18`; 0 if there is none. */
export function referencedNumber(doc: CalDocument, reference: Placed | undefined): number {
  const id =
    reference?.node.kind === SyntaxKind.ObjectReference ? firstOfKind(reference, SyntaxKind.Integer) : undefined;
  return id ? Number(doc.slice(id)) : 0;
}

/** The page that a property names, by number or by name (PRP-005). */
export function referencedPage(doc: CalDocument, reference: Placed | undefined): Type | undefined {
  if (reference?.node.kind !== SyntaxKind.ObjectReference) {
    return undefined;
  }
  const id = firstOfKind(reference, SyntaxKind.Integer);
  const name = firstOfKind(reference, SyntaxKind.Name);
  return { kind: 'Page', id: id && Number(doc.slice(id)), object: name && unquoted(doc.slice(name)) };
}

/** Does the reference say itself that it is a page: `Page 21`? */
export function saysPage(doc: CalDocument, reference: Placed): boolean {
  const word = firstOfKind(reference, SyntaxKind.Word);
  return word !== undefined && foldCase(doc.slice(word)) === 'page';
}
