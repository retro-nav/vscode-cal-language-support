import type { Binding, Scope, Workspace } from './binder.ts';
import { type ObjectDeclaration, declarations, identifier } from './declarations.ts';
import { type CalDocument, type Placed, childrenOf } from './document.ts';
import { K } from './kinds.ts';
import { fold } from './platform.ts';
import { type Unit, type Units, unitBindings, units } from './scopes.ts';

/** One object of a document. */
export interface Part {
  place: Placed;
  declared: ObjectDeclaration;
  units: Units;
}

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
    this.doc = doc;
    this.workspace = workspace;
    const declared = declarations(doc);
    this.objects = [...childrenOf({ node: doc.root, start: 0 })]
      .filter((p) => p.node.kind === K.ObjectDecl)
      .map((place, i) => ({ place, declared: declared[i] }));
  }
  /** The objects that reach into this part of the text. */
  *parts(start: number, end: number): Generator<Part> {
    for (const { place, declared } of this.objects) {
      if (!touches(place, start, end)) {
        continue;
      }
      let u = this.read.get(declared);
      if (!u) {
        this.read.set(declared, (u = units(this.doc, place, declared, this.workspace)));
      }
      yield { place, declared, units: u };
    }
  }
  /** Every name in this part of the text, in order. Names of functions, fields and variables stand here where they are declared too. */
  *between(start: number, end: number): Generator<Binding> {
    for (const { units: u } of this.parts(start, end)) {
      const found: Binding[] = [];
      const add = (all: Binding[]) => {
        for (const b of all) {
          if (b.start <= end && b.end >= start) {
            found.push(b);
          }
        }
      };
      for (const p of [u, ...u.routines.filter((r) => touches(r.place, start, end)).map((r) => r.read())]) {
        add(p.declared);
        for (const unit of p.units) {
          if (touches(unit.place, start, end)) {
            add(this.of(unit));
          }
        }
      }
      yield* found.sort((a, b) => a.start - b.start || b.end - a.end);
    }
  }
  /** The smallest piece of code around a place, with what it can see. */
  codeAt(offset: number): { place: Placed; scope: Scope } | undefined {
    let best: { place: Placed; scope: Scope } | undefined;
    for (const { units: u } of this.parts(offset, offset)) {
      for (const p of [u, ...u.routines.filter((r) => touches(r.place, offset, offset)).map((r) => r.read())]) {
        for (const unit of p.units) {
          if (
            'scope' in unit &&
            touches(unit.place, offset, offset) &&
            (!best || unit.place.node.width < best.place.node.width)
          ) {
            best = unit;
          }
        }
      }
    }
    return best;
  }
  private of(unit: Unit) {
    let found = this.bound.get(unit);
    if (!found) {
      this.bound.set(unit, (found = unitBindings(this.doc, unit, this.workspace)));
    }
    return found;
  }
  /** Every place that names the same thing, piece by piece: between two pieces the caller may do something else, or stop. */
  same(as: Binding): Generator<Binding[]> {
    const wanted = identity(as);
    return wanted === undefined
      ? ([].values() as Generator<Binding[]>)
      : this.uses(
          wanted,
          spellings(as),
          (b) => as.meaning.is !== 'option' || b.start === as.start || !/^\d/.test(this.doc.text[b.start]),
        );
  }
  *uses(wanted: unknown, words: string[], also: (b: Binding) => boolean = () => true): Generator<Binding[]> {
    // An object is declared once, although both its number and its name say so.
    const calls =
      typeof wanted === 'string' && wanted.startsWith(CALLS_ON) ? Number(wanted.slice(CALLS_ON.length)) : undefined;
    const same =
      calls === undefined
        ? (b: Binding) => identity(b) === wanted
        : (b: Binding) =>
            b.meaning.is === 'platform function' &&
            b.meaning.table === calls &&
            RECORD_CALLS.has(b.meaning.function.name);
    const is = (b: Binding) =>
      same(b) &&
      also(b) &&
      !(b.declares && b.meaning.is === 'object' && /^\d+$/.test(this.doc.text.slice(b.start, b.end)));
    for (const { units: u } of this.parts(0, this.doc.text.length)) {
      // Reading for the word is much faster than finding out what each name means.
      const has = (p: Placed) => {
        const text = fold(this.doc.slice(p));
        return words.some((w) => text.includes(w));
      };
      yield u.declared.filter(is);
      for (const unit of u.units) {
        yield this.bound.has(unit) || has(unit.place) ? this.of(unit).filter(is) : [];
      }
      for (const r of u.routines) {
        yield has(r.place)
          ? [r.read()].flatMap((p) => [...p.declared, ...p.units.flatMap((unit) => this.of(unit))]).filter(is)
          : [];
      }
    }
  }
  /** The name at the cursor. Between two names, the one that begins here. */
  at(offset: number): Binding | undefined {
    let best: Binding | undefined;
    const rank = (b: Binding) => (offset < b.end ? 0 : 1);
    for (const b of this.between(offset, offset)) {
      if (!best || rank(b) < rank(best) || (rank(b) === rank(best) && b.end - b.start < best.end - best.start)) {
        best = b;
      }
    }
    return best;
  }
}
/** Functions of a record that reach its table, and what they do there (F-NAV-11). `NEXT` only goes on with what `FIND` began. */
export const RECORD_CALLS = new Map([
  ['INSERT', 'insert'],
  ['MODIFY', 'modify'],
  ['MODIFYALL', 'modify'],
  ['RENAME', 'rename'],
  ['DELETE', 'delete'],
  ['DELETEALL', 'delete'],
  ...['GET', 'FIND', 'FINDFIRST', 'FINDLAST', 'FINDSET', 'ISEMPTY', 'COUNT', 'COUNTAPPROX', 'CALCSUMS'].map(
    (name): [string, string] => [name, 'read'],
  ),
]);
const CALLS_ON = 'calls on table ';
/** What `uses` looks for when all calls on one table are wanted, and the words that stand there. */
export const callsOn = (table: number) => ({
  identity: `${CALLS_ON}${table}`,
  words: [...RECORD_CALLS.keys()].map(fold),
});
const touches = (p: Placed, start: number, end: number) => p.start <= end && p.start + p.node.width >= start;

/** Equal for two names of the same thing, also in two files; undefined for what is not known. Only what the platform adds to one piece of code has no text. */
export function identity({ meaning: m, type }: Pick<Binding, 'meaning' | 'type'>): unknown {
  switch (m.is) {
    case 'variable':
      return m.variable.at < 0 ? m.variable : `variable ${m.variable.at}`;
    case 'field':
      return `field ${m.table.id} ${m.field.id}`;
    case 'function':
      return `function ${m.object.type} ${m.object.id} ${fold(m.function.name)}`;
    case 'platform function':
      return `platform ${m.function.form} ${m.function.owners.join()} ${m.function.name}`;
    case 'trigger event':
      return `event ${m.type} ${m.id} ${m.event.name}`;
    case 'option': {
      const of = m.of && identity({ meaning: m.of, type });
      return typeof of === 'string' ? `option ${m.ordinal} of ${of}` : `option ${m.ordinal} ${type.options?.join()}`;
    }
    case 'object':
      return `object ${m.type} ${m.id ?? fold(m.name)}`;
    case 'column':
      return m.object ? `column ${m.object.id} ${fold(m.name)}` : `column ${m.at}`;
    case 'control':
      return `control ${m.at}`;
    default:
      return undefined;
  }
}
/** Can other files name it? */
export function isShared({ meaning: m, type }: Pick<Binding, 'meaning' | 'type'>): boolean {
  switch (m.is) {
    case 'variable':
    case 'control':
      return false;
    case 'column':
      return m.object !== undefined;
    case 'function':
      return !m.function.local || m.function.publishes !== undefined; // subscribers may name a local publisher
    case 'option':
      return m.of ? isShared({ meaning: m.of, type }) : true;
    default:
      return true;
  }
}
/** One of these stands wherever the thing is named. */
export function spellings({ meaning: m }: Pick<Binding, 'meaning'>): string[] {
  switch (m.is) {
    case 'variable':
      return [fold(m.variable.name), fold(identifier(m.variable.name))]; // OBJ-053
    case 'field':
      return [fold(m.field.name), `field${m.field.id}`]; // PRP-004
    case 'function':
    case 'platform function':
      return [fold(m.function.name)];
    case 'trigger event':
      return [fold(m.event.name)];
    case 'object':
      return [fold(m.object?.name || m.name), ...(m.id === undefined ? [] : [String(m.id)])];
    case 'option':
      return [fold(m.name.trim())];
    case 'column':
    case 'control':
      return [fold(m.name)];
    default:
      return [];
  }
}
