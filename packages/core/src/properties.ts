import elementCatalog from '../../../catalog/elements.json' with { type: 'json' };
import imageCatalog from '../../../catalog/images.json' with { type: 'json' };
import propertyCatalog from '../../../catalog/properties.json' with { type: 'json' };
import type { Workspace } from './binder.ts';
import { pathTo } from './declaring.ts';
import { type ObjectDeclaration, declarations } from './declarations.ts';
import { CalDocument, type Placed, childrenOf } from './document.ts';
import { K } from './kinds.ts';
import { type PlatformTrigger, fold, platformTrigger } from './platform.ts';
import { valueKind } from './property-kinds.ts';
import { units } from './scopes.ts';
import { COLUMNS, QUERY_COLUMNS } from './structure.ts';
import { type Wanted, namesField, valueBindings } from './values.ts';

export interface PlatformProperty { name: string; /** In our own words. */ description?: string; appliesTo?: string[]; values?: string[]; docs?: string }
interface Element { element: string; properties: string[]; triggers?: string[]; topics: Record<string, string> }
const properties = Map.groupBy(propertyCatalog.items as PlatformProperty[], p => fold(p.name)), elements = new Map((elementCatalog.items as unknown as Element[]).map(e => [fold(e.element), e]));

/** What a property means on this element: some names mean several things. */
export function platformProperty(name: string, element = ''): PlatformProperty | undefined {
  const all = properties.get(fold(name)), topic = Object.entries(elements.get(fold(element))?.topics ?? {}).find(([n]) => fold(n) === fold(name))?.[1];
  return all?.find(p => p.docs === topic) ?? all?.[0];
}
/** Properties that take `Yes` and `No` in tables, and an expression on the controls of a page (PRP-001). */
export const valuesOf = (name: string, element: string): string[] => {
  if (element.includes('/') && element.startsWith('page/') && valueKind(name) === 'expression') return ['TRUE', 'FALSE'];
  if (fold(name) === 'image') return element === 'page/Action' || element === 'page/ActionGroup' ? imageCatalog.items as string[] : [];
  return platformProperty(name, element)?.values ?? [];
};

/** Where the cursor is in a list of properties. */
export type PropertyAt = { element: string; /** Properties and triggers that stand there already, in lower case. */ present: Set<string>; start: number; end: number }
  & ({ is: 'name' } | { is: 'value'; property: string; place: Placed; container: Placed; object: Placed; section: string });

/** The name of a property at a place, or its value. Undefined in code, in columns, and where the kind of the entry is not known. */
export function propertyAt(doc: CalDocument, offset: number): PropertyAt | undefined {
  const path = pathTo(doc, offset), at = path.findLastIndex(p => p.node.kind === K.Entry || isSection(p)), container = path[at], object = path.find(p => p.node.kind === K.ObjectDecl);
  if (!container || !object) return undefined;
  const sections = path.slice(0, at + 1).filter(isSection).map(p => sectionName(doc, p)), section = sections[sections.length - 1], type = sections.includes('REQUESTPAGE') || section === 'ACTIONS' ? 'Page' : typeOfObject(doc, object);
  const element = container.node.kind === K.Entry ? entryElement(doc, container, section, type, offset) : section === 'PROPERTIES' ? fold(type) : undefined;
  if (!element || !elements.has(fold(element))) return undefined;
  const all = [...childrenOf(container)].filter(p => p.node.kind === K.Property), property = path.slice(at + 1).find(p => p.node.kind === K.Property), nameOf = (p: Placed) => [...childrenOf(p)][0];
  const present = new Set(all.filter(p => p.start !== property?.start).map(p => fold(doc.slice(nameOf(p))))), found = { element: elements.get(fold(element))!.element, present };
  if (property) {
    const [name, eq] = childrenOf(property), end = name.start + name.node.width;
    if (offset <= end) return { ...found, is: 'name', start: name.start, end };
    if (path.some(p => p.node.kind === K.TriggerBody) || !eq || offset <= eq.start) return undefined;
    return { ...found, is: 'value', property: doc.slice(name), place: property, container, object, section, start: eq.start + eq.node.width, end: property.start + property.node.width };
  }
  // A name that is only half written is no property yet.
  const before = /(^|[;{}])\s*([A-Za-z][A-Za-z:]*)?$/.exec(doc.text.slice(Math.max(container.start, offset - 500), offset));
  if (!before || (before[1] === '{' && container.node.kind === K.Entry)) return undefined;
  const typed = before[2]?.length ?? 0, rest = /^[A-Za-z:]*/.exec(doc.text.slice(offset, offset + 50))![0];
  return { ...found, is: 'name', start: offset - typed, end: offset + (typed && !doc.text.slice(offset + rest.length).startsWith('=') ? rest.length : 0) };
}
/** The actions of a page are the value of its property `ActionList`, and written like a section. */
const isSection = (p: Placed) => p.node.kind === K.Section || p.node.kind === K.ActionList;
function sectionName(doc: CalDocument, section: Placed) { if (section.node.kind === K.ActionList) return 'ACTIONS'; for (const p of childrenOf(section)) if (p.node.kind === K.SectionName) return doc.slice(p); return ''; }
function typeOfObject(doc: CalDocument, object: Placed) { const header = [...childrenOf(object)].find(p => p.node.kind === K.ObjectHeader); return header ? [...childrenOf(header)].filter(p => p.node.kind === K.Word).map(p => doc.slice(p))[1] ?? '' : ''; }
/** The entry of the catalog for one of a section, when the cursor is behind its columns (FMT-041). */
function entryElement(doc: CalDocument, entry: Placed, section: string, type: string, offset: number): string | undefined {
  const columns: string[] = [], wanted = section === 'ELEMENTS' && type === 'Query' ? QUERY_COLUMNS : COLUMNS[section];
  let last = '';
  for (const p of childrenOf(entry)) {
    if (p.start >= offset || columns.length === wanted) break;
    if (p.node.kind === K.Semicolon) { columns.push(last); last = ''; } else if (p.node.kind === K.Column) last = doc.slice(p);
  }
  if (!wanted || columns.length < wanted) return undefined;
  switch (section) {
    case 'FIELDS': return `field/${/^[A-Za-z]*/.exec(columns[3])![0]}`;
    case 'KEYS': return 'key';
    case 'CONTROLS': case 'ACTIONS': return `page/${columns[2]}`;
    case 'DATASET': return `report/${columns[2]}`;
    case 'LABELS': return 'report/Label';
    case 'ELEMENTS': return type === 'Query' ? `query/${columns[2]}` : `xmlport/${columns[4]} ${columns[3]}`;
    default: return undefined;
  }
}

/** Names that may still be written here (F-CMP-5), and triggers (F-CMP-7). `XMLport` triggers carry their direction (FMT-033). */
export function propertyNames({ element, present }: PropertyAt): { properties: PlatformProperty[]; triggers: { name: string; trigger?: PlatformTrigger }[] } {
  const e = elements.get(fold(element))!, free = (n: string) => !present.has(fold(n));
  return {
    properties: e.properties.filter(free).map(n => ({ ...platformProperty(n, element), name: n })),
    triggers: (e.triggers ?? []).filter(free).map(name => ({ name, trigger: triggerOf(name, element) })),
  };
}
export const triggerOf = (name: string, element: string) => platformTrigger(name.slice(name.lastIndexOf(':') + 1), element.startsWith('field/'));

/** What could stand at the cursor inside a value, and the part of the text that it replaces. */
export interface ValueOffer { start: number; end: number; typed: string; values: string[]; /** Words with parentheses: `CONST(…)`. */ words: string[];
  fields?: ObjectDeclaration; records?: string[]; /** Objects of these types, written in this way. */ objects?: { types: string[]; as: 'joined' | 'spaced' | 'number' | 'name' | 'permission' }; unseen?: true }
const FORMULAS = ['Sum', 'Average', 'Exist', 'Count', 'Min', 'Max', 'Lookup'], RUNS = ['Page', 'Report', 'Codeunit', 'XMLport', 'Query'];
/** Behind these a name can begin, and it may also hold most of them itself (PRP-002, PRP-006). */
const LIMITS = /[=,(.):]|\b(?:ELSE|WHERE)\s/g;
/** So many places are tried, from the cursor back. */
const TRIES = 8;

export function valueOffer(doc: CalDocument, offset: number, at: PropertyAt & { is: 'value' }, workspace: Workspace, declared: ObjectDeclaration): ValueOffer | undefined {
  const { property, element } = at, from = at.start + /^[ \t]*\[?/.exec(doc.text.slice(at.start, offset))![0].length, before = doc.text.slice(from, offset), kind = valueKind(property);
  const behind = (pattern: RegExp) => offset + pattern.exec(doc.text.slice(offset, offset + 200))![0].length, whole = { start: from, end: behind(/^[^;}\]\r\n]*?(?=[ \t]*(?:[;}\]\r\n]|$))/), typed: before, words: [] };
  if (kind === 'object') return /[\r\n]/.test(before) ? undefined : { ...whole, values: [], objects: fold(property) === 'runobject' ? { types: RUNS, as: 'spaced' } : fold(property) === 'tableno' ? { types: ['Table'], as: 'number' } : { types: [/page|form/i.test(property) ? 'Page' : 'Table'], as: 'joined' } };
  if (kind === 'permissions') { // `TableData 18=rm`, one after the other
    const one = /(?:^|,)\s*([^,=]*)$/.exec(before);
    return one ? { start: offset - one[1].length, end: behind(/^[^,;=}\r\n]*/), typed: one[1], values: [], words: [], objects: { types: ['Table'], as: 'permission' } } : undefined;
  }
  const values = valuesOf(property, element);
  if (values.length) return /[\r\n(]/.test(before) ? undefined : { ...whole, values };
  if (!NAMES.has(kind) && !namesField(property)) return undefined;

  const words = kind === 'formula' && /^-?\s*[A-Za-z]*$/.test(before) ? FORMULAS : (kind === 'view' || kind === 'filters' || kind === 'link' || kind === 'formula' || kind === 'relation') && /=\s*[A-Za-z]*$/.test(before) ? ['FIELD', 'CONST', 'FILTER']
    : kind === 'view' && /(?:^|\))\s*[A-Za-z]*$/.test(before) ? ['SORTING', 'WHERE'] : kind === 'relation' && /(?:^|\bELSE\s+)[A-Za-z]*$/.test(before) ? ['IF'] : (kind === 'formula' || kind === 'relation') && /[^\s(=,]\s+[A-Za-z]*$/.test(before) ? ['WHERE'] : [];
  const starts = [0, ...[...before.matchAll(LIMITS)].map(m => m.index + m[0].length)].map(i => i + /^[\s"]*/.exec(before.slice(i))![0].length).reverse().slice(0, TRIES);
  const end = behind(/^[^\s,;=().:}\]"]*"?/), simple = { start: offset - /[A-Za-z]*$/.exec(before)![0].length, end, typed: /[A-Za-z]*$/.exec(before)![0], values: [], words };
  const attempt = reduced(doc, at, workspace, declared);
  for (const start of new Set(starts)) {
    // The parser says whether a name begins here; what is still missing behind it is added.
    const quote = before[start - 1] === '"', head = before.slice(0, quote ? start - 1 : start), open = [...head].reduce((n, c) => (c === '(' ? n + 1 : c === ')' ? n - 1 : n), 0), close = ')'.repeat(Math.max(0, open));
    // Without its comparison and a table behind it, a condition reads as a table itself.
    const condition = kind === 'relation' && open === 1 && /\bIF\s*\((?:[^()]|\([^()]*\))*$/i.test(head) ? [`=CONST(1)${close} x`] : [];
    for (const tail of [...condition, ...(kind === 'sourceField' && !head.includes('::') ? ['::x'] : []), close, `=CONST(1)${close}`, `=CONST(1)${close} x`]) {
      const offer = attempt(head, tail);
      if (!offer) continue;
      const place = { start: from + (quote ? start - 1 : start), end, typed: before.slice(start), values: offer.options ?? [], words };
      return { ...place, fields: offer.fields, unseen: offer.unseen, records: offer.records && attempt.records(), objects: offer.objects ? { types: [offer.objects], as: 'name' } : undefined };
    }
  }
  return words.length ? simple : undefined;
}
const NAMES = new Set(['fields', 'formula', 'relation', 'view', 'filters', 'link', 'sourceField', 'element']);

/**
 * Reads the value in a copy of its object that holds only what can say which table a name belongs to: no code and no layout, and of a table
 * nothing but this one entry. So the same functions as everywhere say what the name could be (Q-COR-5).
 */
function reduced(doc: CalDocument, { property, place, container, object, section, start }: PropertyAt & { is: 'value' }, workspace: Workspace, declared: ObjectDeclaration) {
  const { text } = doc, table = declared.type === 'Table', header = [...childrenOf(object)].find(p => p.node.kind === K.ObjectHeader)!, first = `${doc.slice(header).trimEnd()}\r\n{\r\n`;
  let prefix: string, suffix = '';
  if (table) prefix = container.node.kind === K.Entry ? `${first}  ${section}\r\n  {\r\n    ${text.slice(container.start, start)}` : `${first}  PROPERTIES\r\n  {\r\n    ${property}=`;
  else {
    const rest = place.start + place.node.width, until = Math.min(rest, start + /^[^;}\r\n]*/.exec(text.slice(start))![0].length), parts = [...childrenOf(object)].filter(p => p.node.kind === K.Section && !/^(?:CODE|RDLDATA|WORDLAYOUT|OBJECT-PROPERTIES)$/.test(sectionName(doc, p)));
    const mine = parts.find(p => p.start <= start && p.start + p.node.width >= start)!, cut = (p: Placed) => `  ${doc.slice(p)}\r\n`;
    prefix = first + parts.filter(p => p.start < mine.start).map(cut).join('') + '  ' + text.slice(mine.start, start);
    const after = text.slice(until, mine.start + mine.node.width);
    suffix = `${/^\s*[;}]/.test(after) ? '' : ';'}${after}\r\n${parts.filter(p => p.start > mine.start).map(cut).join('')}}\r\n`;
  }
  let records: string[] = [];
  const attempt = (head: string, tail: string): Wanted['offer'] => {
    const wanted: Wanted = { at: prefix.length + head.length }, copy = new CalDocument(`${prefix}${head}x${tail}${table ? `${container.node.kind === K.Entry ? ' }\r\n' : ';\r\n'}  }\r\n}\r\n` : suffix}`);
    const place = [...childrenOf({ node: copy.root, start: 0 })].find(p => p.node.kind === K.ObjectDecl);
    if (!place) return undefined;
    const all = units(copy, place, table ? declared : declarations(copy)[0], workspace);
    for (const u of [...all.units, ...all.routines.filter(r => r.place.start <= wanted.at && r.place.start + r.place.node.width > wanted.at).flatMap(r => r.read().units)]) {
      if (!('sides' in u) || u.place.start > wanted.at || u.place.start + u.place.node.width <= wanted.at) continue;
      valueBindings(workspace, copy.text, u.place, u.property, u.sides, wanted);
      records = [...u.sides.records.values()].map(v => v.name);
    }
    return wanted.offer;
  };
  return Object.assign(attempt, { records: () => records });
}

/** Attributes of functions (DCL-030 and the table before it), in our own words. */
const ATTRIBUTES: Record<string, string> = {
  external: 'Extensions written in AL may call this function.',
  internal: 'Extensions may not call this function.',
  tryfunction: 'Catches errors: if its result is used, an error gives `FALSE` instead of stopping the code. The Boolean result is not declared.',
  integration: 'Publishes an integration event. Arguments: may subscribers see the publisher (`IncludeSender`), and its global variables (`GlobalVarAccess`)? `TRUE` or `FALSE`.',
  business: 'Publishes a business event. The argument says whether subscribers see the publisher (`IncludeSender`): `TRUE` or `FALSE`.',
  eventsubscriber: 'Runs when an event is raised. Arguments: type and number of the publisher, event, element (a field or an action), and what happens without a licence and without a permission: `Skip` or `Error`.',
  test: 'A test. It runs when its codeunit is run.',
  handlerfunctions: 'Functions of this codeunit that answer messages, pages and requests while the test runs. Each of them must be called.',
  transactionmodel: 'How this test treats the changes that it makes in the database.',
  testpermissions: 'With which permissions this test runs.',
};
const attributeText = (name: string) => ATTRIBUTES[fold(name)] ?? (/Handler$/i.test(name) ? 'Answers for the user while a test runs. A test names it in `HandlerFunctions`.' : undefined);

/** A name that says something about its object or function, and is no name of the code: a property, a trigger, an attribute (F-HOV-6). */
export type Labelled = { start: number; end: number; name: string } & ({ is: 'property'; property: PlatformProperty; values: string[]; element: string } | { is: 'trigger'; trigger: PlatformTrigger } | { is: 'attribute'; text: string });
export function labelAt(doc: CalDocument, offset: number): Labelled | undefined {
  const path = pathTo(doc, offset + 1), attribute = path.findLast(p => p.node.kind === K.Attribute);
  if (attribute) {
    const place = [...childrenOf(attribute)].find(p => p.node.kind === K.Ident), name = place && doc.slice(place), text = name && attributeText(name);
    return place && name && text && offset >= place.start && offset < place.start + place.node.width ? { is: 'attribute', name, text, start: place.start, end: place.start + place.node.width } : undefined;
  }
  const at = propertyAt(doc, offset + 1);
  if (at?.is !== 'name' || doc.text.slice(at.end, at.end + 1) !== '=') return undefined;
  const { start, end, element } = at, name = doc.text.slice(start, end), property = platformProperty(name, element);
  if (property) return { is: 'property', name, property, values: valuesOf(name, element), element, start, end };
  const trigger = triggerOf(name, element);
  return trigger && { is: 'trigger', name, trigger, start, end };
}
/** Where the line of a place begins, in columns: triggers stand under their own name (FMT-030). */
export const columnOf = (doc: CalDocument, offset: number) => offset - Math.max(doc.text.lastIndexOf('\n', offset - 1), doc.text.lastIndexOf('\r', offset - 1)) - 1;
