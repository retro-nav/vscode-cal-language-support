import type { Binding, Meaning, Workspace } from './binder.ts';
import { type ObjectDeclaration, declarations, identifier } from './declarations.ts';
import { type CalDocument, type Placed, childrenOf } from './document.ts';
import { K } from './kinds.ts';
import { fold } from './platform.ts';
import { type Unit, type Units, unitBindings, units } from './scopes.ts';

/** One object of a document. */
export interface Part { place: Placed; declared: ObjectDeclaration; units: Units }

/**
 * What stands at a place of a document. Hover, definition, colours and hints all ask here, so that they cannot disagree (Q-COR-5).
 * True for one text and one state of the workspace; made new when either changes. Only what is asked for is read.
 */
export class Meanings {
  private readonly doc: CalDocument;
  private readonly workspace: Workspace;
  private readonly objects: { place: Placed; declared: ObjectDeclaration }[];
  private readonly read = new Map<ObjectDeclaration, Units>();
  private readonly bound = new Map<Unit, Binding[]>();
  constructor(doc: CalDocument, workspace: Workspace) {
    this.doc = doc; this.workspace = workspace;
    const declared = declarations(doc);
    this.objects = [...childrenOf({ node: doc.root, start: 0 })].filter(p => p.node.kind === K.ObjectDecl).map((place, i) => ({ place, declared: declared[i] }));
  }
  /** The objects that reach into this part of the text. */
  *parts(start: number, end: number): Generator<Part> {
    for (const { place, declared } of this.objects) {
      if (!touches(place, start, end)) continue;
      let u = this.read.get(declared);
      if (!u) this.read.set(declared, u = units(this.doc, place, declared, this.workspace));
      yield { place, declared, units: u };
    }
  }
  /** Every name in this part of the text, in order. Names of functions, fields and variables stand here where they are declared too. */
  *between(start: number, end: number): Generator<Binding> {
    for (const { units: u } of this.parts(start, end)) {
      const found: Binding[] = [], add = (all: Binding[]) => { for (const b of all) if (b.start <= end && b.end >= start) found.push(b); };
      for (const p of [u, ...u.routines.filter(r => touches(r.place, start, end)).map(r => r.read())]) { add(p.declared); for (const unit of p.units) if (touches(unit.place, start, end)) add(this.of(unit)); }
      yield* found.sort((a, b) => a.start - b.start || b.end - a.end);
    }
  }
  private of(unit: Unit) {
    let found = this.bound.get(unit);
    if (!found) this.bound.set(unit, found = unitBindings(this.doc, unit, this.workspace));
    return found;
  }
  /** Every place that names the same thing, piece by piece: between two pieces the caller may do something else, or stop. */
  *same(as: Binding): Generator<Binding[]> {
    const wanted = identity(as);
    if (!wanted) return;
    const words = spellings(as.meaning), is = (b: Binding) => identity(b) === wanted && (as.meaning.is !== 'option' || b.start === as.start || !/^\d/.test(this.doc.text[b.start]));
    for (const { units: u } of this.parts(0, this.doc.text.length)) {
      // Reading for the word is much faster than finding out what each name means.
      const has = (p: Placed) => { const text = fold(this.doc.slice(p)); return words.some(w => text.includes(w)); };
      yield u.declared.filter(is);
      for (const unit of u.units) yield this.bound.has(unit) || has(unit.place) ? this.of(unit).filter(is) : [];
      for (const r of u.routines) yield has(r.place) ? [r.read()].flatMap(p => [...p.declared, ...p.units.flatMap(unit => this.of(unit))]).filter(is) : [];
    }
  }
  /** The name at the cursor. Between two names, the one that begins here. */
  at(offset: number): Binding | undefined {
    let best: Binding | undefined;
    const rank = (b: Binding) => (offset < b.end ? 0 : 1);
    for (const b of this.between(offset, offset)) if (!best || rank(b) < rank(best) || (rank(b) === rank(best) && b.end - b.start < best.end - best.start)) best = b;
    return best;
  }
}
const touches = (p: Placed, start: number, end: number) => p.start <= end && p.start + p.node.width >= start;

/** Equal for two names of the same thing; undefined for what is not known. Members of two options with the same list are taken for the same. */
export function identity({ meaning: m, type }: Binding): unknown {
  switch (m.is) {
    case 'variable': return m.variable.at < 0 ? m.variable : `variable ${m.variable.at}`; // what the platform adds has no place
    case 'field': return `field ${m.table.id} ${m.field.id}`;
    case 'function': return `function ${m.object.type} ${m.object.id} ${fold(m.function.name)}`;
    case 'platform function': return m.function;
    case 'option': return `option ${m.ordinal} ${type.options?.join()}`;
    case 'object': return `object ${m.type} ${m.id ?? fold(m.name)}`;
    case 'column': case 'control': return `${m.is} ${m.object?.id} ${m.at}`;
    default: return undefined;
  }
}
/** One of these stands wherever the thing is named. */
function spellings(m: Meaning): string[] {
  switch (m.is) {
    case 'variable': return [fold(m.variable.name), fold(identifier(m.variable.name))]; // OBJ-053
    case 'field': return [fold(m.field.name), `field${m.field.id}`]; // PRP-004
    case 'function': case 'platform function': return [fold(m.function.name)];
    case 'object': return [fold(m.object?.name || m.name), ...(m.id === undefined ? [] : [String(m.id)])];
    case 'option': return [fold(m.name.trim())];
    case 'column': case 'control': return [fold(m.name)];
    default: return [];
  }
}
