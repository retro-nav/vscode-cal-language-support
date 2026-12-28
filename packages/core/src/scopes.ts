import {
  Binder,
  type Binding,
  type Meaning,
  type Scope,
  type Variable,
  type Workspace,
  bound,
  findObject,
  named,
} from './binder.ts';
import { type ObjectDeclaration, identifier, unquoted } from './declarations.ts';
import { type CalDocument, type Placed, childrenOf } from './document.ts';
import { attributeBindings } from './events.ts';
import { K, isTrivia } from './kinds.ts';
import { fold, platformTrigger } from './platform.ts';
import { type Type, UNKNOWN, typeOf } from './types.ts';
import { type Sides, typeMeaning, valueBindings, namesField } from './values.ts';

/** A piece of code, or an expression in a property, and what it can see; or another value, and the tables its names belong to. */
export type Unit = { place: Placed; scope: Scope } | { place: Placed; property: string; sides: Sides };
/** The pieces that hold names, and the names that are declared beside them. */
export interface Pieces {
  units: Unit[];
  declared: Binding[];
}
/** A function, or a field of a table. An object may have thousands, and only what somebody asks about is read. */
export interface Routine {
  place: Placed;
  read(): Pieces;
}
/** All of one object: what stands outside its functions, and these. */
export interface Units extends Pieces {
  routines: Routine[];
}
/** What code can see at one place of the object, on top of what the whole object declares. */
interface Around {
  implicit?: Type;
  around?: Type[];
  requestPage: boolean;
  sides?: (property: string) => Omit<Sides, 'object' | 'records' | 'hidden'>;
}

const isName = (p: Placed) => p.node.kind === K.Ident || p.node.kind === K.QuotedIdent;

/** All code of one object, each piece with its scope. The declarations are those of the text as it is now, not of the index. */
export function units(doc: CalDocument, object: Placed, declared: ObjectDeclaration, workspace: Workspace): Units {
  let found: Unit[] = [];
  let given: Binding[] = [];
  const routines: Routine[] = [];
  const globals = new Map<string, Variable>();
  const controls: NonNullable<Scope['controls']> = new Map();
  const base: Omit<Scope, 'locals' | 'implicit'> = { object: declared, globals, controls };
  const sections = new Map<string, Placed>();
  const name = (p: Placed) => unquoted(doc.slice(p));
  for (const p of childrenOf(object)) {
    if (p.node.kind === K.Section) {
      sections.set(sectionName(p), p);
    }
  }
  // The first one counts: what the user declares comes before what the platform adds.
  const add = (into: Map<string, Variable>, v: Variable) => {
    if (v.name && !into.has(fold(v.name))) {
      into.set(fold(v.name), v);
    }
  };

  /** The first element of a value; a bracket only wraps it (FMT-031). */
  const content = (value: Placed[]) => value.find((c) => !isTrivia(c.node.kind) && c.node.kind !== K.LBracket);
  function sectionName(section: Placed): string {
    for (const p of childrenOf(section)) {
      if (p.node.kind === K.SectionName) {
        return doc.slice(p);
      }
    }
    return '';
  }
  function* inside(section: Placed | undefined, kind: number): Generator<Placed> {
    if (section) {
      for (const p of childrenOf(section)) {
        if (p.node.kind === kind) {
          yield p;
        }
      }
    }
  }
  function within(section: Placed | undefined, wanted: string) {
    for (const p of inside(section, K.Section)) {
      if (sectionName(p) === wanted) {
        return p;
      }
    }
    return undefined;
  }

  // ---- declarations

  /** A name that is given here. */
  const declare = (p: Placed | undefined, meaning: Meaning, type: Type = UNKNOWN) => {
    if (p?.node.width) {
      given.push({ ...bound(meaning, 'global', type), start: p.start, end: p.start + p.node.width, declares: true });
    }
  };
  /** The object in `Record 18`. */
  function typed(p: Placed) {
    const m = typeMeaning(workspace, declared, doc.slice(p));
    if (m) {
      given.push({ ...bound(m.meaning, 'global', m.type), start: p.start + m.at, end: p.start + m.end });
    }
  }
  function variable(place: Placed, scope: Variable['scope']): Variable {
    const v: Variable = { name: '', type: { kind: '' }, at: place.start, scope };
    let called: Placed | undefined;
    for (const p of childrenOf(place)) {
      if (p.node.kind === K.Var) {
        v.byReference = true;
      } else if (isName(p)) {
        v.name = name(p);
        v.at = p.start;
        called = p;
      } else if (p.node.kind === K.Type) {
        v.written = doc.slice(p).replace(/\s+/g, ' ');
        v.type = typeOf(v.written);
        typed(p);
      } else if (p.node.kind === K.TextConst) {
        v.type = { kind: 'Text' };
        v.constant = p;
      }
    }
    declare(called, { is: 'variable', variable: v }, v.type);
    return v;
  }
  function locals(place: Placed, trigger?: string): Map<string, Variable> {
    const own = new Map<string, Variable>();
    for (const p of childrenOf(place)) {
      if (p.node.kind === K.Parameters) {
        for (const q of childrenOf(p)) {
          if (q.node.kind === K.Parameter) {
            add(own, variable(q, 'parameter'));
          }
        }
      } else if (p.node.kind === K.ReturnValue) {
        add(own, variable(p, 'return value'));
      } else if (p.node.kind === K.VarSection) {
        for (const q of childrenOf(p)) {
          if (q.node.kind === K.VarDecl) {
            add(own, variable(q, 'local'));
          }
        }
      }
    }
    // A trigger's parameters are written nowhere in the text.
    if (trigger) {
      for (const p of platformTrigger(trigger, type === 'Table')?.params ?? []) {
        add(own, { name: p.name, type: typeOf(p.type ?? ''), at: -1, scope: 'parameter', byReference: p.byRef });
      }
    }
    return own;
  }
  /** The columns of an entry (FMT-041), and the first element of each property's value. */
  function entry(place: Placed) {
    const columns: string[] = [];
    const properties = new Map<string, Placed>();
    const places: (Placed | undefined)[] = [];
    let last = '';
    let at: Placed | undefined;
    for (const p of childrenOf(place)) {
      const { kind } = p.node;
      if (kind === K.Column || kind === K.Missing) {
        last = doc.slice(p);
        at = p;
      } else if (kind === K.Semicolon || kind === K.RBrace) {
        columns.push(last);
        places.push(at);
        last = '';
        at = undefined;
      } else if (kind === K.Property) {
        const [n, , ...value] = childrenOf(p);
        const v = content(value);
        if (v) {
          properties.set(doc.slice(n), v);
        }
      }
    }
    return { columns, properties, places, nameAt: places[3]?.start ?? place.start };
  }
  const number = (reference: Placed | undefined) => {
    if (reference?.node.kind === K.ObjectReference) {
      for (const p of childrenOf(reference)) {
        if (p.node.kind === K.Integer) {
          return Number(doc.slice(p));
        }
      }
    }
    return 0;
  };
  /** The page that a property names, by number or by name (PRP-005). */
  function page(reference: Placed | undefined, needsWord = false): Type | undefined {
    if (reference?.node.kind !== K.ObjectReference) {
      return undefined;
    }
    let word = '';
    let id: number | undefined;
    let called: string | undefined;
    for (const p of childrenOf(reference)) {
      if (p.node.kind === K.Word) {
        word = doc.slice(p);
      } else if (p.node.kind === K.Integer) {
        id = Number(doc.slice(p));
      } else if (p.node.kind === K.Name) {
        called = unquoted(doc.slice(p));
      }
    }
    return needsWord && fold(word) !== 'page' ? undefined : { kind: 'Page', id, object: called };
  }
  /** The record of that page; the page itself where it cannot be seen (RES-004). */
  function tableOf(page: Type | undefined): Type | undefined {
    const o = page && findObject(workspace, declared, page);
    return !o ? page : o.table ? { kind: 'Record', id: o.table } : undefined;
  }
  const property = (section: Placed | undefined, wanted: string) => {
    for (const p of inside(section, K.Property)) {
      const [n, , ...value] = childrenOf(p);
      if (doc.slice(n) === wanted) {
        return content(value);
      }
    }
    return undefined;
  };

  const yes = (value: Placed | undefined) => !!value && fold(doc.slice(value)) === 'yes';

  /** One whose name nobody knows, because its table is not here (RES-004). */
  let hidden: Type | undefined;
  /** Data items and table elements by name. */
  const records = new Map<string, Variable>();
  /** The record of a data item or a table element: named by its own column, or else by its table (OBJ-030, OBJ-040). */
  function record(
    written: Placed | undefined,
    id: number,
    at: number,
    scope: Variable['scope'],
    temporary: boolean,
  ): Type | undefined {
    if (!id) {
      return undefined;
    }
    const type: Type = { kind: 'Record', id, ...(temporary && { temporary }) };
    const called = (written && name(written)) || findObject(workspace, declared, type)?.name;
    if (called) {
      const v: Variable = { name: called, type, at: written?.node.width ? written.start : at, scope };
      add(records, v);
      if (declared.type === 'Query') {
        add(records, { ...v, name: identifier(called) }); // OBJ-053; code cannot name it
      } else {
        add(globals, v);
      }
      declare(written, { is: 'variable', variable: v }, type);
    } else {
      hidden ??= type;
      if (declared.type !== 'Query') {
        (base.nameless ??= []).push(type);
      }
    }
    return type;
  }

  const { type } = declared;
  const requestPage = sections.get('REQUESTPAGE');
  const code = sections.get('CODE');
  for (const vars of inside(code, K.VarSection)) {
    for (const v of inside(vars, K.VarDecl)) {
      add(globals, variable(v, 'global'));
    }
  }
  /** What the names in the properties of an entry belong to. */
  const sides = new Map<number, Around['sides']>();
  /** The record of each entry of the dataset: its own, or for a column that of the data item around it (OBJ-032). */
  const dataset = new Map<number, Type | undefined>();
  const open: { indent: number; record?: Type }[] = [];
  const columns = new Map(declared.columns.map((c) => [c.at, c]));
  /** What a report's layout can name: its columns and labels (OBJ-034). */
  const inLayout = {
    fields: new Map<string, Meaning>(),
    parameters: new Map<string, { meaning: Meaning; length: number }>(),
  };
  for (const e of inside(sections.get(type === 'Query' ? 'ELEMENTS' : 'DATASET'), K.Entry)) {
    if (type !== 'Report' && type !== 'Query') {
      break;
    }
    const {
      columns: [, indent, kind],
      properties,
      places: [, , , called],
    } = entry(e);
    const level = Number(indent) || 0;
    while (open.length && open[open.length - 1].indent >= level) {
      open.pop();
    }
    const parent = open[open.length - 1]?.record;
    if (fold(kind ?? '') === 'dataitem') {
      const own = record(
        called,
        number(properties.get('DataItemTable')),
        e.start,
        'data item',
        yes(properties.get('Temporary')),
      );
      const reference = properties.get('DataItemLinkReference');
      open.push({ indent: level, record: own });
      sides.set(e.start, () => ({ left: own, right: reference ? records.get(fold(name(reference)))?.type : parent })); // PRP-030
    } else {
      const source = properties.get('DataSource');
      const column = columns.get((called?.node.width ? called : source)?.start ?? -1);
      const f = source && parent && findObject(workspace, declared, parent);
      const field = f && named(f).fields.get(fold(doc.slice(source)));
      if (called?.node.width && type === 'Report') {
        const own = name(called);
        const meaning: Meaning = { is: 'column', name: own, at: called.start, type: UNKNOWN };
        const caption = properties.get('IncludeCaption');
        declare(called, meaning);
        inLayout.fields.set(own, meaning);
        if (yes(caption)) {
          inLayout.parameters.set(`${own}Caption`, { meaning, length: own.length });
        }
      } else if (called && column) {
        declare(called, { is: 'column', name: column.name, at: column.at, type: UNKNOWN, object: declared });
      }
      sides.set(e.start, () => ({
        left: parent,
        column: column && {
          ...column,
          field: source ? doc.slice(source) : '',
          type: field ? typeOf(field.type, field.options) : UNKNOWN,
        },
      }));
    }
    if (type === 'Report') {
      dataset.set(e.start, open[open.length - 1]?.record);
    }
  }
  if (type === 'Report') {
    for (const e of inside(sections.get('LABELS'), K.Entry)) {
      const {
        places: [, called],
      } = entry(e);
      if (!called?.node.width) {
        continue;
      }
      const meaning: Meaning = { is: 'column', name: name(called), at: called.start, type: UNKNOWN, label: true };
      declare(called, meaning);
      inLayout.parameters.set(meaning.name, { meaning, length: meaning.name.length });
    }
  }
  const elements = new Map<number, Type>();
  if (type === 'XMLport') {
    const around: { indent: number; record?: Type }[] = [];
    for (const e of inside(sections.get('ELEMENTS'), K.Entry)) {
      const {
        columns: [, indent, called, , source],
        properties,
      } = entry(e);
      const own = properties.get('VariableName');
      const level = Number(indent) || 0;
      while (around.length && around[around.length - 1].indent >= level) {
        around.pop();
      }
      const parent = around[around.length - 1]?.record;
      const link = properties.get('LinkTable');
      if (fold(source ?? '') === 'table') {
        const type = record(
          own,
          number(properties.get('SourceTable')),
          e.start,
          'element',
          yes(properties.get('Temporary')),
        );
        if (type) {
          elements.set(e.start, type);
        }
        around.push({ indent: level, record: type });
        sides.set(e.start, () => ({ left: type, right: link ? records.get(fold(name(link)))?.type : undefined }));
      } else {
        if (fold(source ?? '') === 'text') {
          const v: Variable = {
            name: own ? name(own) : unquoted(called ?? ''),
            type: { kind: 'Text' },
            at: own?.start ?? e.start,
            scope: 'element',
          };
          add(globals, v);
          declare(own, { is: 'variable', variable: v }, v.type);
        }
        sides.set(e.start, () => ({ left: parent, right: parent }));
      }
    }
  }
  /** Parts by the number of their control (PRP-034). */
  const parts = new Map<string, Type | undefined>();
  for (const section of [sections.get('CONTROLS'), within(requestPage, 'CONTROLS')]) {
    for (const e of inside(section, K.Entry)) {
      const {
        columns: [id],
        properties,
      } = entry(e);
      const own = properties.get('Name');
      const part = page(properties.get('PagePartID'));
      const provider = properties.get('ProviderID');
      if (part) {
        parts.set(id, part);
      }
      if (own) {
        const control = {
          name: name(own),
          at: own.start,
          part: part && (part.id ?? findObject(workspace, declared, part)?.id),
        };
        controls.set(fold(control.name), control);
        declare(
          own,
          { is: 'control', name: control.name, at: control.at, type: UNKNOWN },
          control.part === undefined ? UNKNOWN : { kind: 'Part', id: control.part },
        );
      }
      if (part) {
        sides.set(e.start, (property) =>
          /^sub/i.test(property)
            ? { left: tableOf(part), right: provider ? tableOf(parts.get(doc.slice(provider))) : pageRecord }
            : { left: pageRecord, right: pageRecord },
        );
      }
    }
  }

  // ---- what the platform adds (OBJ-001)

  const system = (name: string, type: Type, into = globals) => add(into, { name, type, at: -1, scope: 'system' });
  const source =
    type === 'Report' || type === 'XMLport'
      ? number(property(within(requestPage, 'PROPERTIES'), 'SourceTable'))
      : declared.table;
  const rec: Type | undefined = source
    ? {
        kind: 'Record',
        id: source,
        ...(type === 'Page' &&
          yes(property(sections.get('PROPERTIES'), 'SourceTableTemporary')) && { temporary: true }),
      }
    : undefined; // OBJ-023
  if (rec && type === 'XMLport') {
    system('Rec', { kind: '' }); // seen in reports only
  } else if (rec && type !== 'Codeunit') {
    system('Rec', rec);
    system('xRec', rec);
  }
  if (type === 'Table') {
    system('CurrFieldNo', { kind: 'Integer' });
  }
  if (type === 'Page') {
    system('CurrPage', { kind: 'CurrPage' });
  }
  if (type === 'Report') {
    system('CurrReport', { kind: 'Report', id: declared.id });
  }
  if (type === 'XMLport') {
    system('currXMLport', { kind: 'XMLport', id: declared.id });
  }
  if (requestPage) {
    system('RequestOptionsPage', { kind: 'CurrPage' });
  }
  /** Outside data items, and in every function (OBJ-002, OBJ-036, OBJ-052). In a codeunit only `OnRun` has a record (OBJ-003). */
  const implicit =
    type === 'Query' ? { kind: 'Query', id: declared.id } : type === 'Codeunit' || type === 'XMLport' ? undefined : rec;

  /** The table of the page, or of the request page; a table's own. */
  const pageRecord = declared.table || rec ? (rec ?? { kind: 'Record', id: declared.table }) : undefined;

  const fields = new Map(type === 'Table' ? declared.fields.map((f) => [f.at, f]) : []);
  /** The field that an entry declares, and where its name stands. */
  function fieldOf(entry: Placed) {
    let n = 0;
    for (const p of childrenOf(entry)) {
      if (p.node.kind === K.Semicolon) {
        n++;
      } else if (n === 2 && p.node.kind === K.Column) {
        const declared = fields.get(p.start);
        return declared && { place: p, declared };
      }
    }
    return undefined;
  }
  const functions = new Map(declared.functions.map((f) => [f.at, f]));

  // ---- code

  function value(place: Placed, property: string, around: Around) {
    found.push({
      place,
      property,
      sides: {
        left: around.implicit,
        right: around.implicit,
        ...around.sides?.(property),
        object: declared,
        records,
        hidden,
      },
    });
  }
  function unit(place: Placed, own: Map<string, Variable>, around: Around) {
    if (around.requestPage) {
      system('CurrPage', { kind: 'CurrPage' }, own);
    }
    found.push({ place, scope: { ...base, locals: own, implicit: around.implicit, around: around.around } });
  }
  /** A layout is not read as code, and may be larger than everything else: its names are looked for only when somebody asks (OBJ-034). */
  function layout(place: Placed): Routine {
    let known: Pieces | undefined;
    return {
      place,
      read() {
        if (known) {
          return known;
        }
        const names: Binding[] = [];
        for (const m of doc
          .slice(place)
          .matchAll(
            /(?<![\p{L}\p{N}_])(Fields|Parameters)!([\p{L}\p{N}_]+)|<(?:DataField>|Field Name=")([^<"]*)[<"]|<ReportParameter Name="([^"]*)"/gu,
          )) {
          const word = m[2] ?? m[3] ?? m[4];
          const start = place.start + m.index + m[0].lastIndexOf(word);
          const field = m[3] !== undefined || m[1] === 'Fields';
          const parameter = field ? undefined : inLayout.parameters.get(word);
          const meaning = field ? inLayout.fields.get(word) : parameter?.meaning;
          // Of `NameCaption` only `Name` is the column. What is not found stays unknown: the platform adds names (OBJ-034).
          if (meaning) {
            names.push({ ...bound(meaning, 'global'), start, end: start + (parameter?.length ?? word.length) });
          }
        }
        return (known = { units: [], declared: names });
      },
    };
  }
  let reading = false;
  const fieldEntries = new Set<number>();
  if (type === 'Table') {
    for (const e of inside(sections.get('FIELDS'), K.Entry)) {
      fieldEntries.add(e.start);
    }
  }
  function routine(place: Placed, around: Around): Routine {
    let known: Pieces | undefined;
    return {
      place,
      read() {
        if (known) {
          return known;
        }
        const outer = { found, given };
        found = [];
        given = [];
        reading = true;
        walk(place, around);
        known = { units: found, declared: given };
        ({ found, given } = outer);
        reading = false;
        return known;
      },
    };
  }
  function walk(place: Placed, around: Around, property = '') {
    const { kind } = place.node;
    if (kind === K.Property) {
      const [n, ...rest] = childrenOf(place);
      for (const p of rest) {
        walk(p, around, doc.slice(n));
      }
      return;
    }
    if (VALUES.has(kind) || ((kind === K.Text || kind === K.Name) && namesField(property))) {
      value(place, property, around);
      return;
    }
    if (
      !reading &&
      (kind === K.Function || kind === K.EventHandler || (kind === K.Entry && fieldEntries.has(place.start)))
    ) {
      routines.push(routine(place, around));
      return;
    }
    if (kind === K.Function || kind === K.EventHandler || kind === K.TriggerBody) {
      const own = locals(place, kind === K.TriggerBody ? property.slice(property.lastIndexOf(':') + 1) : undefined);
      let here = around;
      if (type === 'Codeunit' && property === 'OnRun' && rec) {
        system('Rec', rec, own);
        here = { ...around, implicit: rec };
      }
      for (const p of childrenOf(place)) {
        if (p.node.kind === K.Block) {
          unit(p, own, here);
        } else if (p.node.kind === K.Attribute) {
          given.push(...attributeBindings(doc, p, declared, workspace));
        } else if (isName(p)) {
          const f = functions.get(p.start);
          if (f) {
            declare(p, { is: 'function', object: declared, function: f }, typeOf(f.returns));
          }
        }
      }
      return;
    }
    if (kind === K.ExpressionValue) {
      unit(place, new Map(), around);
      return;
    }
    if (kind === K.VarSection) {
      return;
    }
    if (kind === K.Raw) {
      if (type === 'Report') {
        routines.push(layout(place));
      }
      return;
    }
    if (kind === K.ObjectHeader) {
      for (const p of childrenOf(place)) {
        if (p.node.kind === K.ObjectName || p.node.kind === K.Integer) {
          declare(p, { is: 'object', type, object: declared, name: declared.name, id: declared.id });
        }
      }
      return;
    }
    let here = around;
    if (kind === K.Section && sectionName(place) === 'REQUESTPAGE') {
      here = { ...around, requestPage: true };
    }
    if (kind === K.Entry) {
      const own = dataset.get(place.start);
      const element = elements.get(place.start);
      const field = fields.size ? fieldOf(place) : undefined;
      if (own) {
        here = { ...here, implicit: own, around: around.implicit && [around.implicit] };
      }
      if (element) {
        here = { ...here, around: [element, ...(around.around ?? [])] };
      }
      if (sides.has(place.start)) {
        here = { ...here, sides: sides.get(place.start) };
      }
      const { properties } = entry(place);
      const run = properties.get('RunObject');
      // Not in a page: the action stands in the trigger's record all the same.
      if (run) {
        const target = tableOf(page(run, true));
        here = { ...here, sides: (property) => (/^run/i.test(property) ? { left: target, right: pageRecord } : {}) };
      }
      if (field) {
        declare(
          field.place,
          { is: 'field', table: declared, field: field.declared },
          typeOf(field.declared.type, field.declared.options),
        );
      }
    }
    if (place.node.children) {
      for (const p of childrenOf(place)) {
        walk(p, here, property);
      }
    }
  }
  walk(object, { implicit, around: rec && type === 'XMLport' ? [rec] : undefined, requestPage: false });
  return { units: found, declared: given, routines };
}
const VALUES = new Set<number>([
  K.ObjectReference,
  K.FieldList,
  K.CalcFormula,
  K.TableRelation,
  K.View,
  K.Link,
  K.FilterList,
  K.Permissions,
  K.SourceField,
  K.ElementReference,
]);

/** The meaning of the names in one piece. */
export function unitBindings(doc: CalDocument, unit: Unit, workspace: Workspace): Binding[] {
  if ('sides' in unit) {
    return valueBindings(workspace, doc.text, unit.place, unit.property, unit.sides);
  }
  const binder = new Binder(workspace, doc.text, unit.scope);
  binder.code(unit.place);
  return binder.found;
}
/** The meaning of every name in an object, in no particular order. */
export function bindings(
  doc: CalDocument,
  object: Placed,
  declared: ObjectDeclaration,
  workspace: Workspace,
): Binding[] {
  const all = units(doc, object, declared, workspace);
  return [all, ...all.routines.map((r) => r.read())].flatMap((p) => [
    ...p.declared,
    ...p.units.flatMap((u) => unitBindings(doc, u, workspace)),
  ]);
}
