import functionCatalog from '../../../../catalog/functions.json' with { type: 'json' };
import optionCatalog from '../../../../catalog/option-types.json' with { type: 'json' };
import triggerCatalog from '../../../../catalog/triggers.json' with { type: 'json' };
import tableCatalog from '../../../../catalog/system-tables.json' with { type: 'json' };
import eventCatalog from '../../../../catalog/trigger-events.json' with { type: 'json' };
import type { ObjectDeclaration } from '../declarations/declarations.ts';

/** Names are compared without case (LEX-003). */
export const foldCase = (name: string) => name.toLowerCase();

// ---- functions

export interface PlatformParameter {
  name: string;
  type?: string;
  optional?: boolean;
  byRef?: boolean;
  repeats?: boolean;
}
export interface PlatformFunction {
  name: string;
  form: string;
  owners: string[];
  signatures: { params: PlatformParameter[]; returns?: { type?: string; optional?: boolean } }[];
  docs?: string;
  undocumented?: boolean;
  /** In our own words. */
  description?: string;
  /** When its result is not used, a failure stops the code (EXP-023). */
  stops?: boolean;
}
/** `Rec.FIND` is a method, `PAGE.RUN(21)` is static. */
type OwnedForm = 'method' | 'static';

const STATIC_PREFIX = 'static ';
const ownerKey = (form: string, owner: string) => `${form} ${foldCase(owner)}`;

const globalFunctions = new Map<string, PlatformFunction>();
const functionsByOwner = new Map<string, Map<string, PlatformFunction>>();

function functionsOf(key: string): Map<string, PlatformFunction> {
  const known = functionsByOwner.get(key);
  if (known) {
    return known;
  }
  const functions = new Map<string, PlatformFunction>();
  functionsByOwner.set(key, functions);
  return functions;
}
// TypeScript infers one exact shape per entry of the catalog, and these do not overlap enough for a plain cast.
for (const platformFunction of functionCatalog.items as unknown as PlatformFunction[]) {
  const name = foldCase(platformFunction.name);
  if (platformFunction.form === 'global') {
    globalFunctions.set(name, platformFunction);
    continue;
  }
  for (const owner of platformFunction.owners) {
    functionsOf(ownerKey(platformFunction.form, owner)).set(name, platformFunction);
  }
}

/** `STRLEN(x)` */
export const platformFunction = (name: string) => globalFunctions.get(foldCase(name));
export const platformMethod = (owner: string, name: string, form: OwnedForm = 'method') =>
  functionsByOwner.get(ownerKey(form, owner))?.get(foldCase(name));

/** Their names as Microsoft writes them. */
export function* platformFunctions() {
  for (const { name } of globalFunctions.values()) {
    yield name;
  }
}
export function* platformMethods(owner: string, form: OwnedForm = 'method') {
  for (const { name } of functionsByOwner.get(ownerKey(form, owner))?.values() ?? []) {
    yield name;
  }
}
export function* staticOwners() {
  for (const key of functionsByOwner.keys()) {
    if (key.startsWith(STATIC_PREFIX)) {
      yield key.slice(STATIC_PREFIX.length).toUpperCase();
    }
  }
}
export const hasStatics = (name: string) => functionsByOwner.has(ownerKey('static', name));

// ---- option types

const optionTypesByName = new Map(optionCatalog.items.map((optionType) => [foldCase(optionType.name), optionType]));
/** `TEXTENCODING::UTF8` (EXP-042) */
export const platformOption = (name: string) => optionTypesByName.get(foldCase(name));
export function* optionTypes() {
  for (const { name } of optionTypesByName.values()) {
    yield name;
  }
}

// ---- tables

interface CatalogTable {
  id: number;
  name: string;
  fields: { id: number; name: string; type: string; length?: number; options?: string[] }[];
}
const declarationOf = ({ id, name, fields }: CatalogTable): ObjectDeclaration => ({
  type: 'Table',
  id,
  name,
  at: -1,
  table: id,
  functions: [],
  columns: [],
  fields: fields.map((field) => ({
    id: field.id,
    name: field.name,
    at: -1,
    type: `${field.type}${field.length ?? ''}`,
    class: '', // the help does not name it
    options: field.options?.join(',') ?? '',
    caption: '',
  })),
});
const tablesById = new Map((tableCatalog.items as CatalogTable[]).map((table) => [table.id, declarationOf(table)]));
const tablesByName = new Map([...tablesById.values()].map((table) => [foldCase(table.name), table]));

/** Tables of the platform, which exports do not contain (OBJ-015). */
export const systemTable = (id: number) => tablesById.get(id);
export const systemTableNamed = (name: string) => tablesByName.get(foldCase(name));
export const systemTables = () => tablesById.values();

// ---- events and triggers

/** An event that tables or pages publish without any source text (DCL-043). */
export interface TriggerEvent {
  name: string;
  publisher: string;
  params: PlatformParameter[];
}
const eventKey = (publisher: string, name: string) => `${foldCase(publisher)} ${foldCase(name)}`;
const eventsByKey = new Map(
  (eventCatalog.items as TriggerEvent[]).map((event) => [eventKey(event.publisher, event.name), event]),
);
export const triggerEvent = (publisher: string, name: string) => eventsByKey.get(eventKey(publisher, name));
export const triggerEvents = () => eventsByKey.values();

export interface PlatformTrigger {
  name: string;
  appliesTo: string[];
  params?: PlatformParameter[];
  docs?: string;
  returns?: { type: string };
}
const triggersByName = Map.groupBy(triggerCatalog.items as PlatformTrigger[], (trigger) => foldCase(trigger.name));

/** Whether a trigger returns a value; undefined when nobody knows it, or when only some of the triggers of this name do. */
export function returnsValue(trigger: string): boolean | undefined {
  const [first, ...others] = (triggersByName.get(foldCase(trigger)) ?? []).map(({ returns }) => returns !== undefined);
  return others.every((other) => other === first) ? first : undefined;
}

/** A trigger with its parameters, which the text of an object never shows. */
export function platformTrigger(name: string, inTable: boolean): PlatformTrigger | undefined {
  const sameName = triggersByName.get(foldCase(name)) ?? [];
  // `OnLookup` has a parameter on pages and none in tables.
  const place = inTable ? 'Fields' : 'Fields on pages';
  return sameName.find((trigger) => trigger.appliesTo.includes(place)) ?? sameName[0];
}
