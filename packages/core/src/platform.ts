import functionCatalog from '../../../catalog/functions.json' with { type: 'json' };
import optionCatalog from '../../../catalog/option-types.json' with { type: 'json' };
import triggerCatalog from '../../../catalog/triggers.json' with { type: 'json' };
import tableCatalog from '../../../catalog/system-tables.json' with { type: 'json' };
import eventCatalog from '../../../catalog/trigger-events.json' with { type: 'json' };
import type { ObjectDeclaration } from './declarations.ts';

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

/** Names are compared without case (LEX-003). */
export const fold = (name: string) => name.toLowerCase();

const byOwner = new Map<string, Map<string, PlatformFunction>>();
const globals = new Map<string, PlatformFunction>();
for (const f of functionCatalog.items as unknown as PlatformFunction[]) {
  if (f.form === 'global') {
    globals.set(fold(f.name), f);
    continue;
  }
  for (const owner of f.owners) {
    const key = `${f.form} ${fold(owner)}`;
    let of = byOwner.get(key);
    if (!of) {
      byOwner.set(key, (of = new Map()));
    }
    of.set(fold(f.name), f);
  }
}
/** `STRLEN(x)` */
export const platformFunction = (name: string) => globals.get(fold(name));
/** `Rec.FIND`, or with `static` as in `PAGE.RUN(21)`. */
export const platformMethod = (owner: string, name: string, form: 'method' | 'static' = 'method') =>
  byOwner.get(`${form} ${fold(owner)}`)?.get(fold(name));
/** Their names as Microsoft writes them. */
export function* platformFunctions() {
  for (const f of globals.values()) {
    yield f.name;
  }
}
export function* platformMethods(owner: string, form: 'method' | 'static' = 'method') {
  for (const f of byOwner.get(`${form} ${fold(owner)}`)?.values() ?? []) {
    yield f.name;
  }
}
export function* staticOwners() {
  for (const key of byOwner.keys()) {
    if (key.startsWith('static ')) {
      yield key.slice(7).toUpperCase();
    }
  }
}
export function* optionTypes() {
  for (const o of options.values()) {
    yield o.name;
  }
}
export const hasStatics = (name: string) => byOwner.has(`static ${fold(name)}`);

const options = new Map((optionCatalog.items as { name: string; values: string[] }[]).map((o) => [fold(o.name), o]));
/** `TEXTENCODING::UTF8` (EXP-042) */
export const platformOption = (name: string) => options.get(fold(name));

const tables = new Map<number, ObjectDeclaration>();
for (const t of tableCatalog.items as {
  id: number;
  name: string;
  fields: { id: number; name: string; type: string; length?: number; options?: string[] }[];
}[]) {
  tables.set(t.id, {
    type: 'Table',
    id: t.id,
    name: t.name,
    at: -1,
    table: t.id,
    functions: [],
    columns: [],
    fields: t.fields.map((f) => ({
      id: f.id,
      name: f.name,
      at: -1,
      type: `${f.type}${f.length ?? ''}`,
      class: 'Normal',
      options: f.options?.join(',') ?? '',
      caption: '',
    })),
  });
}
/** Tables of the platform, which exports do not contain (OBJ-015). */
export const systemTable = (id: number) => tables.get(id);
const tableNames = new Map([...tables.values()].map((t) => [fold(t.name), t]));
export const systemTableNamed = (name: string) => tableNames.get(fold(name));
export const systemTables = () => tables.values();

/** An event that tables or pages publish without any source text (DCL-043). */
export interface TriggerEvent {
  name: string;
  publisher: string;
  params: PlatformParameter[];
}
const events = new Map((eventCatalog.items as TriggerEvent[]).map((e) => [`${fold(e.publisher)} ${fold(e.name)}`, e]));
export const triggerEvent = (publisher: string, name: string) => events.get(`${fold(publisher)} ${fold(name)}`);
export const triggerEvents = () => events.values();

export interface PlatformTrigger {
  name: string;
  appliesTo: string[];
  params?: PlatformParameter[];
  docs?: string;
}
const triggers = Map.groupBy(triggerCatalog.items as PlatformTrigger[], (t) => fold(t.name));
/** A trigger with its parameters, which the text of an object never shows. */
export function platformTrigger(name: string, inTable: boolean): PlatformTrigger | undefined {
  // `OnLookup` has a parameter on pages and none in tables.
  const all = triggers.get(fold(name)) ?? [];
  const of = (place: string) => all.find((t) => t.appliesTo.includes(place));
  return (inTable ? of('Fields') : of('Fields on pages')) ?? all[0];
}
