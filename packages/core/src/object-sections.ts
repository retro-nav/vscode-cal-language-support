import { type CalDocument, type Placed, childrenOf } from './document.ts';
import { K } from './kinds.ts';
import { unquoted } from './names.ts';
import { childrenOfKind, firstOfKind, propertyParts } from './place-queries.ts';
import { fold } from './platform.ts';
import type { Type } from './types.ts';

/** One entry of a list: its positional columns (FMT-041), and the first element of each property's value. */
export interface ObjectEntry {
  columns: string[];
  places: (Placed | undefined)[];
  properties: Map<string, Placed>;
}

export function sectionName(doc: CalDocument, section: Placed): string {
  const name = firstOfKind(section, K.SectionName);
  return name ? doc.slice(name) : '';
}

export function sectionsOf(doc: CalDocument, object: Placed): Map<string, Placed> {
  const sections = new Map<string, Placed>();
  for (const section of childrenOfKind(object, K.Section)) {
    sections.set(sectionName(doc, section), section);
  }
  return sections;
}

export function* entriesOf(section: Placed | undefined): Generator<Placed> {
  if (section) {
    yield* childrenOfKind(section, K.Entry);
  }
}

export function propertyOf(doc: CalDocument, section: Placed | undefined, wanted: string): Placed | undefined {
  if (section) {
    for (const property of childrenOfKind(section, K.Property)) {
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
      case K.Column:
      case K.Missing:
        column = child;
        break;
      case K.Semicolon:
      case K.RBrace:
        entry.columns.push(column ? doc.slice(column) : '');
        entry.places.push(column);
        column = undefined;
        break;
      case K.Property: {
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
  value !== undefined && fold(doc.slice(value)) === 'yes';

/** The number in `Table18`; 0 if there is none. */
export function referencedNumber(doc: CalDocument, reference: Placed | undefined): number {
  const id = reference?.node.kind === K.ObjectReference ? firstOfKind(reference, K.Integer) : undefined;
  return id ? Number(doc.slice(id)) : 0;
}

/** The page that a property names, by number or by name (PRP-005). */
export function referencedPage(doc: CalDocument, reference: Placed | undefined): Type | undefined {
  if (reference?.node.kind !== K.ObjectReference) {
    return undefined;
  }
  const id = firstOfKind(reference, K.Integer);
  const name = firstOfKind(reference, K.Name);
  return { kind: 'Page', id: id && Number(doc.slice(id)), object: name && unquoted(doc.slice(name)) };
}

/** Does the reference say itself that it is a page: `Page 21`? */
export function saysPage(doc: CalDocument, reference: Placed): boolean {
  const word = firstOfKind(reference, K.Word);
  return word !== undefined && fold(doc.slice(word)) === 'page';
}
