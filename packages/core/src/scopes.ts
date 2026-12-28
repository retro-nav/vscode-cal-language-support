import { Binder, type Binding, type Scope, type Variable, type Workspace } from './binder.ts';
import { type ObjectDeclaration, unquoted } from './declarations.ts';
import { type CalDocument, type Placed, childrenOf } from './document.ts';
import { K, isTrivia } from './kinds.ts';
import { fold, platformTrigger, systemTable } from './platform.ts';
import { type Type, typeOf } from './types.ts';

/** A piece of code, or an expression in a property, and what it can see. */
export interface Unit { place: Placed; scope: Scope }
/** What code can see at one place of the object, on top of what the whole object declares. */
interface Around { implicit?: Type; around?: Type[]; requestPage: boolean }

const isName = (p: Placed) => p.node.kind === K.Ident || p.node.kind === K.QuotedIdent;

/** All code of one object, each piece with its scope. The declarations are those of the text as it is now, not of the index. */
export function units(doc: CalDocument, object: Placed, declared: ObjectDeclaration, workspace: Workspace): Unit[] {
  const found: Unit[] = [], globals = new Map<string, Variable>(), controls: NonNullable<Scope['controls']> = new Map();
  const base: Omit<Scope, 'locals' | 'implicit'> = { object: declared, globals, controls };
  const sections = new Map<string, Placed>(), name = (p: Placed) => unquoted(doc.slice(p));
  for (const p of childrenOf(object)) if (p.node.kind === K.Section) sections.set(sectionName(p), p);
  // The first one counts: what the user declares comes before what the platform adds.
  const add = (into: Map<string, Variable>, v: Variable) => { if (v.name && !into.has(fold(v.name))) into.set(fold(v.name), v); };

  /** The first element of a value; a bracket only wraps it (FMT-031). */
  const content = (value: Placed[]) => value.find(c => !isTrivia(c.node.kind) && c.node.kind !== K.LBracket);
  function sectionName(section: Placed): string { for (const p of childrenOf(section)) if (p.node.kind === K.SectionName) return doc.slice(p); return ''; }
  function* inside(section: Placed | undefined, kind: number): Generator<Placed> { if (section) for (const p of childrenOf(section)) if (p.node.kind === kind) yield p; }
  function within(section: Placed | undefined, wanted: string) { for (const p of inside(section, K.Section)) if (sectionName(p) === wanted) return p; return undefined; }

  // ---- declarations

  function variable(place: Placed, scope: Variable['scope']): Variable {
    const v: Variable = { name: '', type: { kind: '' }, at: place.start, scope };
    for (const p of childrenOf(place)) {
      if (p.node.kind === K.Var) v.byReference = true;
      else if (isName(p)) { v.name = name(p); v.at = p.start; }
      else if (p.node.kind === K.Type) v.type = typeOf(doc.slice(p).replace(/\s+/g, ' '));
      else if (p.node.kind === K.TextConst) { v.type = { kind: 'Text' }; v.constant = p; }
    }
    return v;
  }
  function locals(place: Placed, trigger?: string): Map<string, Variable> {
    const own = new Map<string, Variable>();
    for (const p of childrenOf(place)) {
      if (p.node.kind === K.Parameters) for (const q of childrenOf(p)) { if (q.node.kind === K.Parameter) add(own, variable(q, 'parameter')); }
      else if (p.node.kind === K.ReturnValue) add(own, variable(p, 'return value'));
      else if (p.node.kind === K.VarSection) for (const q of childrenOf(p)) if (q.node.kind === K.VarDecl) add(own, variable(q, 'local'));
    }
    // A trigger's parameters are written nowhere in the text.
    if (trigger) for (const p of platformTrigger(trigger, type === 'Table')?.params ?? []) add(own, { name: p.name, type: typeOf(p.type ?? ''), at: -1, scope: 'parameter', byReference: p.byRef });
    return own;
  }
  /** The columns of an entry (FMT-041), and the first element of each property's value. */
  function entry(place: Placed) {
    const columns: string[] = [], properties = new Map<string, Placed>();
    let last = '', at = place.start, nameAt = place.start;
    for (const p of childrenOf(place)) {
      const { kind } = p.node;
      if (kind === K.Column || kind === K.Missing) { last = doc.slice(p); at = p.start; }
      else if (kind === K.Semicolon || kind === K.RBrace) { if (columns.push(last) === 4) nameAt = at; last = ''; }
      else if (kind === K.Property) { const [n, , ...value] = childrenOf(p), v = content(value); if (v) properties.set(doc.slice(n), v); }
    }
    return { columns, properties, nameAt };
  }
  const number = (reference: Placed | undefined) => { if (reference?.node.kind === K.ObjectReference) for (const p of childrenOf(reference)) if (p.node.kind === K.Integer) return Number(doc.slice(p)); return 0; };
  const property = (section: Placed | undefined, wanted: string) => { for (const p of inside(section, K.Property)) { const [n, , ...value] = childrenOf(p); if (doc.slice(n) === wanted) return content(value); } return undefined; };

  /** The record of a data item or a table element: named by its own column, or else by its table (OBJ-030, OBJ-040). */
  function record(written: string, id: number, at: number, scope: Variable['scope']): Type | undefined {
    if (!id) return undefined;
    const type: Type = { kind: 'Record', id }, called = written || (workspace.object('Table', id) ?? systemTable(id))?.name;
    if (called) add(globals, { name: called, type, at, scope }); else (base.nameless ??= []).push(type);
    return type;
  }

  const { type } = declared, requestPage = sections.get('REQUESTPAGE'), code = sections.get('CODE');
  for (const vars of inside(code, K.VarSection)) for (const v of inside(vars, K.VarDecl)) add(globals, variable(v, 'global'));
  /** The record of each entry of the dataset: its own, or for a column that of the data item around it (OBJ-032). */
  const records = new Map<number, Type | undefined>(), open: { indent: number; record?: Type }[] = [];
  for (const e of inside(sections.get('DATASET'), K.Entry)) {
    const { columns: [, indent, kind, called], properties, nameAt } = entry(e), level = Number(indent) || 0;
    while (open.length && open[open.length - 1].indent >= level) open.pop();
    if (fold(kind ?? '') === 'dataitem') open.push({ indent: level, record: record(unquoted(called ?? ''), number(properties.get('DataItemTable')), nameAt, 'data item') });
    records.set(e.start, open[open.length - 1]?.record);
  }
  const elements = new Map<number, Type>();
  if (type === 'XMLport') for (const e of inside(sections.get('ELEMENTS'), K.Entry)) {
    const { columns: [, , called, , source], properties } = entry(e), own = properties.get('VariableName'), written = own ? name(own) : '';
    if (fold(source ?? '') === 'table') { const type = record(written, number(properties.get('SourceTable')), own?.start ?? e.start, 'element'); if (type) elements.set(e.start, type); }
    else if (fold(source ?? '') === 'text') add(globals, { name: written || unquoted(called ?? ''), type: { kind: 'Text' }, at: own?.start ?? e.start, scope: 'element' });
  }
  for (const section of [sections.get('CONTROLS'), within(requestPage, 'CONTROLS')]) for (const e of inside(section, K.Entry)) {
    const { properties } = entry(e), own = properties.get('Name');
    if (own) controls.set(fold(name(own)), { name: name(own), at: own.start, part: number(properties.get('PagePartID')) || undefined });
  }

  // ---- what the platform adds (OBJ-001)

  const system = (name: string, type: Type, into = globals) => add(into, { name, type, at: -1, scope: 'system' });
  const source = type === 'Report' || type === 'XMLport' ? number(property(within(requestPage, 'PROPERTIES'), 'SourceTable')) : declared.table;
  const rec: Type | undefined = source ? { kind: 'Record', id: source } : undefined;
  if (rec && type === 'XMLport') system('Rec', { kind: '' }); // seen in reports only
  else if (rec && type !== 'Codeunit') { system('Rec', rec); system('xRec', rec); }
  if (type === 'Table') system('CurrFieldNo', { kind: 'Integer' });
  if (type === 'Page') system('CurrPage', { kind: 'CurrPage' });
  if (type === 'Report') system('CurrReport', { kind: 'Report', id: declared.id });
  if (type === 'XMLport') system('currXMLport', { kind: 'XMLport', id: declared.id });
  if (requestPage) system('RequestOptionsPage', { kind: 'CurrPage' });
  /** Outside data items, and in every function (OBJ-002, OBJ-036, OBJ-052). In a codeunit only `OnRun` has a record (OBJ-003). */
  const implicit = type === 'Query' ? { kind: 'Query', id: declared.id } : type === 'Codeunit' || type === 'XMLport' ? undefined : rec;

  // ---- code

  function unit(place: Placed, own: Map<string, Variable>, around: Around) {
    if (around.requestPage) system('CurrPage', { kind: 'CurrPage' }, own);
    found.push({ place, scope: { ...base, locals: own, implicit: around.implicit, around: around.around } });
  }
  function walk(place: Placed, around: Around, property = '') {
    const { kind } = place.node;
    if (kind === K.Property) { const [n, ...rest] = childrenOf(place); for (const p of rest) walk(p, around, doc.slice(n)); return; }
    if (kind === K.Function || kind === K.EventHandler || kind === K.TriggerBody) {
      const own = locals(place, kind === K.TriggerBody ? property.slice(property.lastIndexOf(':') + 1) : undefined);
      let here = around;
      if (type === 'Codeunit' && property === 'OnRun' && rec) { system('Rec', rec, own); here = { ...around, implicit: rec }; }
      for (const p of childrenOf(place)) if (p.node.kind === K.Block) unit(p, own, here);
      return;
    }
    if (kind === K.ExpressionValue) { unit(place, new Map(), around); return; }
    if (kind === K.VarSection || kind === K.ObjectHeader) return;
    let here = around;
    if (kind === K.Section && sectionName(place) === 'REQUESTPAGE') here = { ...around, requestPage: true };
    if (kind === K.Entry && records.has(place.start)) { const own = records.get(place.start); if (own) here = { ...around, implicit: own, around: around.implicit && [around.implicit] }; }
    if (kind === K.Entry && elements.has(place.start)) here = { ...around, around: [elements.get(place.start)!, ...(around.around ?? [])] };
    if (place.node.children) for (const p of childrenOf(place)) walk(p, here, property);
  }
  walk(object, { implicit, around: rec && type === 'XMLport' ? [rec] : undefined, requestPage: false });
  return found;
}

/** The meaning of every name in the code of an object. */
export function bindings(doc: CalDocument, object: Placed, declared: ObjectDeclaration, workspace: Workspace): Binding[] {
  return units(doc, object, declared, workspace).flatMap(u => {
    const binder = new Binder(workspace, doc.text, u.scope);
    binder.code(u.place);
    return binder.found;
  });
}
