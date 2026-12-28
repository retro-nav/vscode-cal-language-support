import { type CalDocument, type Placed, childrenOf } from '../../document/document.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import { childrenOfKind, endOf, firstOfKind, pathTo } from '../../document/place-queries.ts';
import { type PlatformTrigger, foldCase } from '../../platform/platform.ts';
import { type PlatformProperty, catalogElement, platformProperty, triggerOf } from '../../platform/property-catalog.ts';
import { COLUMNS, QUERY_COLUMNS } from '../../parser/structure.ts';
import { matchLength } from '../../text/text-match.ts';

interface PropertyRange {
  element: string;
  /** Properties and triggers that stand there already, in lower case. */
  present: Set<string>;
  start: number;
  end: number;
}
export type PropertyNameAt = PropertyRange & { is: 'name' };
export type PropertyValueAt = PropertyRange & {
  is: 'value';
  property: string;
  place: Placed;
  container: Placed;
  object: Placed;
  section: string;
};
/** Where the cursor is in a list of properties. */
export type PropertyAt = PropertyNameAt | PropertyValueAt;

/** The entry or section around the cursor that holds properties, and what the catalog calls it. */
interface PropertyList {
  element: string;
  section: string;
  object: Placed;
  container: Placed;
  /** From the container down to the character before the cursor. */
  inside: Placed[];
}

/** The name of a property at a place, or its value. Undefined in code, in columns, and where the kind of the entry is not known. */
export function propertyAt(doc: CalDocument, offset: number): PropertyAt | undefined {
  const list = propertyListAt(doc, offset);
  if (!list) {
    return undefined;
  }
  const written = childrenOfKind(list.container, SyntaxKind.Property);
  const property = propertyAround(doc, offset, list, written);
  const others = written.filter((other) => other.start !== property?.start);
  const present = new Set(others.map((other) => foldCase(propertyName(doc, other))));
  return property
    ? insideProperty(doc, offset, { list, present, property })
    : betweenProperties(doc, offset, list, present);
}

function propertyListAt(doc: CalDocument, offset: number): PropertyList | undefined {
  const path = pathTo(doc, offset);
  const depth = path.findLastIndex((place) => place.node.kind === SyntaxKind.Entry || isSection(place));
  const container = path[depth];
  const object = path.find((place) => place.node.kind === SyntaxKind.ObjectDecl);
  if (!container || !object) {
    return undefined;
  }
  const sections = path
    .slice(0, depth + 1)
    .filter(isSection)
    .map((place) => sectionName(doc, place));
  const section = sections[sections.length - 1];
  const type = sections.includes('REQUESTPAGE') || section === 'ACTIONS' ? 'Page' : typeOfObject(doc, object);
  const name = elementName(doc, offset, container, { section, type });
  const element = name && catalogElement(name)?.element;
  return element ? { element, section, object, container, inside: path.slice(depth + 1) } : undefined;
}

/** The property at the cursor, unless the cursor is behind its end. */
function propertyAround(
  doc: CalDocument,
  offset: number,
  { inside }: PropertyList,
  written: Placed[],
): Placed | undefined {
  // Blanks behind a value belong to no property, but without a semicolon its next word is written there.
  const property =
    inside.find((place) => place.node.kind === SyntaxKind.Property) ??
    written.findLast((place) => endOf(place) < offset && !doc.text.slice(endOf(place), offset).trim());
  if (!property) {
    return undefined;
  }
  // It may hold its semicolon, and behind that the next one begins.
  const text = doc.slice(property).trimEnd();
  const isClosed = firstOfKind(property, SyntaxKind.TriggerBody) ? /\bEND;$/i.test(text) : text.endsWith(';');
  return isClosed && offset >= property.start + text.length ? undefined : property;
}

function insideProperty(
  doc: CalDocument,
  offset: number,
  { list, present, property }: { list: PropertyList; present: Set<string>; property: Placed },
): PropertyAt | undefined {
  const { element, section, object, container, inside } = list;
  const [name, equals] = childrenOf(property);
  if (offset <= endOf(name)) {
    return { is: 'name', element, present, start: name.start, end: endOf(name) };
  }
  if (inside.some((place) => place.node.kind === SyntaxKind.TriggerBody) || !equals || offset <= equals.start) {
    return undefined;
  }
  return {
    is: 'value',
    element,
    present,
    property: doc.slice(name),
    place: property,
    container,
    object,
    section,
    start: endOf(equals),
    end: endOf(property),
  };
}

/** What stands before a name that is only half written, and is no property yet: a sign, then its letters. */
const HALF_WRITTEN_NAME = /(^|[;{}])\s*([A-Za-z][A-Za-z:]*)?$/;
const LONGEST_GAP = 500;
const LONGEST_NAME = 50;

function betweenProperties(
  doc: CalDocument,
  offset: number,
  { element, container }: PropertyList,
  present: Set<string>,
): PropertyNameAt | undefined {
  if (!isBetweenBraces(container, offset)) {
    return undefined;
  }
  const before = HALF_WRITTEN_NAME.exec(doc.text.slice(Math.max(container.start, offset - LONGEST_GAP), offset));
  if (!before || (before[1] === '{' && container.node.kind === SyntaxKind.Entry)) {
    return undefined;
  }
  const typedLength = before[2]?.length ?? 0;
  const restLength = matchLength(/^[A-Za-z:]*/, doc.text.slice(offset, offset + LONGEST_NAME));
  const replacesRest = typedLength > 0 && !doc.text.slice(offset + restLength).startsWith('=');
  return {
    is: 'name',
    element,
    present,
    start: offset - typedLength,
    end: offset + (replacesRest ? restLength : 0),
  };
}

function isBetweenBraces(container: Placed, offset: number): boolean {
  const braces = [...childrenOf(container)].filter(
    ({ node }) => node.width && (node.kind === SyntaxKind.LBrace || node.kind === SyntaxKind.RBrace),
  );
  const last = braces.at(-1);
  if (!last || offset <= braces[0].start) {
    return false;
  }
  return last.node.kind !== SyntaxKind.RBrace || offset <= last.start;
}

/** The actions of a page are the value of its property `ActionList`, and written like a section. */
export const isSection = ({ node }: Placed): boolean =>
  node.kind === SyntaxKind.Section || node.kind === SyntaxKind.ActionList;

export function sectionName(doc: CalDocument, section: Placed): string {
  if (section.node.kind === SyntaxKind.ActionList) {
    return 'ACTIONS';
  }
  const name = firstOfKind(section, SyntaxKind.SectionName);
  return name ? doc.slice(name) : '';
}

export function propertyName(doc: CalDocument, property: Placed): string {
  const [name] = childrenOf(property);
  return name ? doc.slice(name) : '';
}

function typeOfObject(doc: CalDocument, object: Placed): string {
  const header = firstOfKind(object, SyntaxKind.ObjectHeader);
  const type = header && childrenOfKind(header, SyntaxKind.Word)[1];
  return type ? doc.slice(type) : '';
}

function elementName(
  doc: CalDocument,
  offset: number,
  container: Placed,
  owner: { section: string; type: string },
): string | undefined {
  if (container.node.kind === SyntaxKind.Entry) {
    return entryElement(columnsBefore(doc, offset, container, owner), owner);
  }
  return owner.section === 'PROPERTIES' ? owner.type : undefined;
}

/** The columns of an entry. Undefined when the cursor is not behind all of them (FMT-041). */
function columnsBefore(
  doc: CalDocument,
  offset: number,
  entry: Placed,
  { section, type }: { section: string; type: string },
): string[] | undefined {
  const count = section === 'ELEMENTS' && type === 'Query' ? QUERY_COLUMNS : COLUMNS[section];
  const columns: string[] = [];
  let last = '';
  for (const place of childrenOf(entry)) {
    if (place.start >= offset || columns.length === count) {
      break;
    }
    if (place.node.kind === SyntaxKind.Semicolon) {
      columns.push(last);
      last = '';
    } else if (place.node.kind === SyntaxKind.Column) {
      last = doc.slice(place);
    }
  }
  return count && columns.length >= count ? columns : undefined;
}

/** The name in the catalog for an entry of a section. */
function entryElement(
  columns: string[] | undefined,
  { section, type }: { section: string; type: string },
): string | undefined {
  if (!columns) {
    return undefined;
  }
  switch (section) {
    case 'FIELDS':
      return `field/${/^[A-Za-z]*/.exec(columns[3])?.[0] ?? ''}`;
    case 'KEYS':
      return 'key';
    case 'CONTROLS':
    case 'ACTIONS':
      return `page/${columns[2]}`;
    case 'DATASET':
      return `report/${columns[2]}`;
    case 'LABELS':
      return 'report/Label';
    case 'ELEMENTS':
      return type === 'Query' ? `query/${columns[2]}` : `xmlport/${columns[4]} ${columns[3]}`;
    default:
      return undefined;
  }
}

/** Names that may still be written here (F-CMP-5), and triggers (F-CMP-7). */
export function propertyNames({ element, present }: PropertyAt): {
  properties: PlatformProperty[];
  triggers: { name: string; trigger?: PlatformTrigger }[];
} {
  const known = catalogElement(element);
  if (!known) {
    throw new Error(`the catalog has no element ${element}`);
  }
  const isMissing = (name: string) => !present.has(foldCase(name));
  return {
    properties: known.properties.filter(isMissing).map((name) => ({ ...platformProperty(name, element), name })),
    triggers: (known.triggers ?? []).filter(isMissing).map((name) => ({ name, trigger: triggerOf(name, element) })),
  };
}

/** Where the line of a place begins, in columns: triggers stand under their own name (FMT-030). */
export const columnOf = (doc: CalDocument, offset: number): number =>
  offset - Math.max(doc.text.lastIndexOf('\n', offset - 1), doc.text.lastIndexOf('\r', offset - 1)) - 1;
