import type { Binding, Scope, Variable, Workspace } from './binding/binding.ts';
import { type LanguageText, textConstant } from '../declarations/constant.ts';
import { type ObjectDeclaration, declarations, unquoted } from '../declarations/declarations.ts';
import type { CalDocument, Placed } from '../document/document.ts';
import { type WantedMeaning, identity, meansWanted, spellings } from './identity.ts';
import { SyntaxKind } from '../syntax/kinds.ts';
import { eachOfKind, touches } from '../document/place-queries.ts';
import { foldCase } from '../text/fold-case.ts';
import { type Pieces, type Unit, type Units, bindingsOfUnit, units } from './scopes/scopes.ts';

export {
  type CallsOnTable,
  RECORD_CALLS,
  type Identity,
  type RecordAction,
  type WantedMeaning,
  callsOn,
  identity,
  identityOfFunction,
  identityOfObject,
  isShared,
  movedIdentity,
  spellings,
} from './identity.ts';

/** One object of a document. */
export interface Part {
  place: Placed;
  declared: ObjectDeclaration;
  units: Units;
}

export interface CodeWithNames {
  place: Placed;
  names: Binding[];
  /** By their names, in small letters. */
  locals: ReadonlyMap<string, Variable>;
}

/** A function or field, or what stands outside of them: the names that are given there, and its code. */
export interface Piece {
  declared: Binding[];
  code: CodeWithNames[];
}

/**
 * What stands at a place of a document. Hover, definition, colours and hints all ask here, so that they cannot disagree (Q-COR-5).
 * True for one text and one state of the workspace; made new when either changes. Only what is asked for is read.
 */
export class Meanings {
  private readonly doc: CalDocument;
  private readonly workspace: Workspace;
  private readonly objects: { place: Placed; declared: ObjectDeclaration }[];
  private readonly unitsOfObjects = new Map<ObjectDeclaration, Units>();
  private readonly bindingsOfUnits = new Map<Unit, Binding[]>();

  constructor(doc: CalDocument, workspace: Workspace) {
    this.doc = doc;
    this.workspace = workspace;
    const declared = declarations(doc);
    this.objects = [...eachOfKind({ node: doc.root, start: 0 }, SyntaxKind.ObjectDecl)].map((place, index) => ({
      place,
      declared: declared[index],
    }));
  }

  /** A table of which everything is known (SEM-100). */
  table(id: number): ObjectDeclaration | undefined {
    const table = this.workspace.object('Table', id);
    return table && !table.damaged && !this.workspace.isDoubled?.(table) ? table : undefined;
  }

  /** The texts of a text constant; none for any other variable. */
  textsOf({ constant }: Variable): LanguageText[] {
    return constant ? textConstant(this.doc, constant) : [];
  }

  /** The objects that reach into this part of the text. */
  *parts(start: number, end: number): Generator<Part> {
    for (const { place, declared } of this.objects) {
      if (touches(place, start, end)) {
        yield { place, declared, units: this.unitsOf(place, declared) };
      }
    }
  }

  /** Every name in this part of the text, in order. Names of functions, fields and variables stand here where they are declared too. */
  *between(start: number, end: number): Generator<Binding> {
    for (const part of this.parts(start, end)) {
      const found: Binding[] = [];
      const add = (bindings: Binding[]) => {
        for (const binding of bindings) {
          if (binding.start <= end && binding.end >= start) {
            found.push(binding);
          }
        }
      };
      for (const { declared, units } of piecesBetween(part.units, start, end)) {
        add(declared);
        for (const unit of units) {
          if (touches(unit.place, start, end)) {
            add(this.bindingsOf(unit));
          }
        }
      }
      yield* found.sort((a, b) => a.start - b.start || b.end - a.end);
    }
  }

  /** Everything, piece by piece: the names that are given, and those in code. */
  *pieces(): Generator<Piece> {
    for (const { units } of this.parts(0, this.doc.text.length)) {
      yield this.namesIn(units);
      for (const routine of units.routines) {
        yield this.namesIn(routine.read());
      }
    }
  }
  /** Every piece of code, with the names in it. */
  *code(): Generator<CodeWithNames> {
    for (const { code } of this.pieces()) {
      yield* code;
    }
  }
  private namesIn({ declared, units }: Pieces): Piece {
    const code = units.filter((unit) => 'scope' in unit);
    return {
      declared,
      code: code.map((unit) => ({
        place: unit.place,
        names: this.bindingsOf(unit),
        locals: unit.scope.locals,
      })),
    };
  }

  /** What has this name in the whole object around a place: a variable, or a data item or element (RES-015). */
  globalNamed(name: string, offset: number): Variable | undefined {
    for (const { units } of this.parts(offset, offset)) {
      for (const pieces of [units, ...units.routines.map((routine) => routine.read())]) {
        const code = pieces.units.find((unit) => 'scope' in unit);
        if (code) {
          return code.scope.globals.get(foldCase(name));
        }
      }
    }
    return undefined;
  }

  /** The smallest piece of code around a place, with what it can see. */
  codeAt(offset: number): { place: Placed; scope: Scope } | undefined {
    let smallest: { place: Placed; scope: Scope } | undefined;
    for (const part of this.parts(offset, offset)) {
      for (const code of codeAround(part.units, offset)) {
        if (!smallest || code.place.node.width < smallest.place.node.width) {
          smallest = code;
        }
      }
    }
    return smallest;
  }

  /** The name at the cursor. Between two names, the one that begins here. */
  at(offset: number): Binding | undefined {
    let best: Binding | undefined;
    for (const binding of this.between(offset, offset)) {
      if (!best || isCloser(binding, best, offset)) {
        best = binding;
      }
    }
    return best;
  }

  /** Every place that names the same thing, piece by piece: between two pieces the caller may do something else, or stop. */
  *same(as: Binding): Generator<Binding[]> {
    const wanted = identity(as);
    if (wanted === undefined) {
      return;
    }
    const isOption = as.meaning.is === 'option';
    const isWrittenAsName = (binding: Binding) => !/^\d/.test(this.doc.text[binding.start]);
    yield* this.uses(
      wanted,
      spellings(as),
      (binding) => !isOption || binding.start === as.start || isWrittenAsName(binding),
    );
  }

  /** The same for whatever is wanted. One of the words stands wherever it is named. */
  *uses(
    wanted: WantedMeaning,
    words: string[],
    also: (binding: Binding) => boolean = () => true,
  ): Generator<Binding[]> {
    const isMeant = meansWanted(wanted);
    yield* this.where(words, (binding) => isMeant(binding) && also(binding) && !this.isNumberInHeader(binding));
  }

  /** Every name there is, also where a property holds it. What is declared, or stands in an attribute, has no place of its own. */
  *all(): Generator<{ place?: Placed; names: Binding[] }> {
    for (const { units } of this.parts(0, this.doc.text.length)) {
      for (const pieces of [units, ...units.routines]) {
        const { declared, units: parts } = 'read' in pieces ? pieces.read() : pieces;
        yield { names: declared };
        for (const unit of parts) {
          yield { place: unit.place, names: this.bindingsOf(unit) };
        }
      }
    }
  }

  /** Every place that spells one of these names, given in small letters, whatever it means there. */
  *spelled(names: string[]): Generator<Binding[]> {
    const wanted = new Set(names);
    yield* this.where(names, ({ start, end }) => wanted.has(foldCase(unquoted(this.doc.text.slice(start, end)))));
  }

  private *where(words: string[], isUse: (binding: Binding) => boolean): Generator<Binding[]> {
    // Reading for the word is much faster than finding out what each name means.
    const holdsWord = (place: Placed) => {
      const text = foldCase(this.doc.slice(place));
      return words.some((word) => text.includes(word));
    };
    for (const { units } of this.parts(0, this.doc.text.length)) {
      yield units.declared.filter(isUse);
      for (const unit of units.units) {
        yield this.bindingsOfUnits.has(unit) || holdsWord(unit.place) ? this.bindingsOf(unit).filter(isUse) : [];
      }
      for (const routine of units.routines) {
        yield holdsWord(routine.place) ? this.bindingsOfPieces(routine.read()).filter(isUse) : [];
      }
    }
  }

  /** An object is declared once, although both its number and its name say so. */
  private isNumberInHeader({ declares, meaning, start, end }: Binding): boolean {
    return declares === true && meaning.is === 'object' && /^\d+$/.test(this.doc.text.slice(start, end));
  }

  private unitsOf(place: Placed, declared: ObjectDeclaration): Units {
    const known = this.unitsOfObjects.get(declared);
    if (known) {
      return known;
    }
    const read = units(this.doc, place, declared, this.workspace);
    this.unitsOfObjects.set(declared, read);
    return read;
  }

  private bindingsOf(unit: Unit): Binding[] {
    const known = this.bindingsOfUnits.get(unit);
    if (known) {
      return known;
    }
    const found = bindingsOfUnit(this.doc, unit, this.workspace);
    this.bindingsOfUnits.set(unit, found);
    return found;
  }

  private bindingsOfPieces({ declared, units }: Pieces): Binding[] {
    return [...declared, ...units.flatMap((unit) => this.bindingsOf(unit))];
  }
}

/** What stands outside the functions, and what each function holds that reaches into this part of the text. */
function* piecesBetween(units: Units, start: number, end: number): Generator<Pieces> {
  yield units;
  for (const routine of units.routines) {
    if (touches(routine.place, start, end)) {
      yield routine.read();
    }
  }
}

function* codeAround(units: Units, offset: number) {
  for (const pieces of piecesBetween(units, offset, offset)) {
    for (const unit of pieces.units) {
      if ('scope' in unit && touches(unit.place, offset, offset)) {
        yield unit;
      }
    }
  }
}

function isCloser(binding: Binding, best: Binding, offset: number): boolean {
  const reachesOn = offset < binding.end;
  if (reachesOn !== offset < best.end) {
    return reachesOn;
  }
  return binding.end - binding.start < best.end - best.start;
}
