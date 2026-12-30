import type { FunctionDeclaration, ObjectDeclaration } from '../../declarations/declarations.ts';
import type { CalDocument, Placed } from '../../document/document.ts';
import type { Binding, Bound, Workspace } from '../../meaning/binding/binding.ts';
import { hiddenBy, unproven } from '../../meaning/binding/call-forms.ts';
import { identity } from '../../meaning/identity.ts';
import type { Meanings } from '../../meaning/meanings.ts';
import { foldCase } from '../../platform/platform.ts';
import { OBJECT_KINDS, type Type } from '../../platform/types.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import { objectIdentity } from '../checks/object-properties.ts';
import { Routines } from '../checks/routines.ts';
import { isRunByPlatform } from '../checks/run-by-platform.ts';

/** Why something is kept although nothing names it, as its own declaration says (RES-031, DCL-027, DCL-032). */
export type DeclaredReason = 'platform' | 'publisher' | 'external' | 'notification';

/** An object, a field, or a function that others may call. */
export interface DeclaredThing {
  kind: 'object' | 'field' | 'function';
  identity: string;
  /** The object that it is, or belongs to. */
  object: { type: string; id: number };
  /** Of an object or field. */
  id?: number;
  /** In small letters. */
  name: string;
  start: number;
  end: number;
  kept?: DeclaredReason;
}

/** What one document says about use in the whole project. Plain data without doubles, so that threads can send it. */
export interface FileUses {
  /** Without what the document itself uses. */
  declared: DeclaredThing[];
  /** Identities. */
  used: string[];
  /** Objects that are only the type of a variable, or stand in `Permissions` (RES-030). */
  named: string[];
  /** Names in small letters whose meaning is not known, and every word of objects that could not be read (RES-033). */
  doubtful: string[];
  /** Tables whose fields `TRANSFERFIELDS` copies by number (SEM-054). */
  copied: number[];
  numbers: number[];
  /** That `FIELD` of a `RecordRef` gets. */
  fieldNumbers: number[];
  /** What stands in the code as a whole text, in small letters: it may name a function. */
  texts: string[];
}

const OLD_TYPES = new Set(['form', 'dataport']);
const WORDS = /[\p{L}\p{N}_]+/gu;
const NUMBERS = /(?<![\w.@"])\d{1,10}(?![\w.])/g;
const FIELD_NUMBERS = /\.FIELD\s*\(\s*(\d+)\s*\)/gi;
const TEXTS = /'([^'\r\n]{1,128})'/g;

/** Notes what a document declares, and what it uses. */
export function usesOfFile(doc: CalDocument, meanings: Meanings, workspace: Workspace): FileUses {
  return new FileUsesReader(doc, workspace).read(meanings);
}

class FileUsesReader {
  private readonly doc: CalDocument;
  private readonly workspace: Workspace;
  private readonly routines: Routines;
  private readonly declared: DeclaredThing[] = [];
  /** The function that is declared in a routine, and the object that is declared at a place. */
  private readonly identities = new Map<Placed, unknown>();
  private readonly used = new Set<string>();
  private readonly named = new Set<string>();
  private readonly doubtful = new Set<string>();
  private readonly copied = new Set<number>();
  private readonly numbers = new Set<number>();
  private readonly fieldNumbers = new Set<number>();
  private readonly texts = new Set<string>();

  constructor(doc: CalDocument, workspace: Workspace) {
    this.doc = doc;
    this.workspace = workspace;
    this.routines = new Routines(doc);
  }

  read(meanings: Meanings): FileUses {
    for (const { place, names } of meanings.all()) {
      // First what is declared, because what stands in a thing is no use of it.
      for (const name of names.filter(({ declares }) => declares)) {
        this.noteDeclared(name);
      }
      for (const name of names.filter(({ declares }) => !declares)) {
        this.use(name, place);
      }
      this.noteCopies(names);
      if (place && (place.node.kind === SyntaxKind.Block || place.node.kind === SyntaxKind.ExpressionValue)) {
        this.noteLiterals(this.doc.slice(place));
      }
    }
    for (const object of this.routines.objects) {
      if (this.isUnread(object)) {
        addAll(this.doubtful, foldCase(this.doc.slice(object)).match(WORDS) ?? []);
      }
    }
    return {
      declared: this.declared.filter((thing) => !this.used.has(thing.identity)),
      used: [...this.used],
      named: [...this.named].filter((object) => !this.used.has(object)),
      doubtful: [...this.doubtful],
      copied: [...this.copied],
      numbers: [...this.numbers],
      fieldNumbers: [...this.fieldNumbers],
      texts: [...this.texts],
    };
  }

  /** It has errors, or is of a type that NAV 2018 does not have: what its names mean is not read, or not all of it. */
  private isUnread(object: Placed): boolean {
    return object.node.hasProblem || OLD_TYPES.has(foldCase(objectIdentity(this.doc, object).type ?? ''));
  }

  // ---- what is declared

  private noteDeclared(name: Binding) {
    const { meaning, start, end } = name;
    const known = identity(name);
    const place = this.routines.around(start)?.place;
    const add = (
      kind: DeclaredThing['kind'],
      self: ObjectDeclaration,
      more: Pick<DeclaredThing, 'name' | 'id' | 'kept'>,
    ) => {
      const object = this.routines.objectAround(start);
      if (typeof known === 'string' && object && !this.isUnread(object) && !this.workspace.isDoubled?.(self)) {
        this.declared.push({ kind, identity: known, object: { type: self.type, id: self.id }, start, end, ...more });
      }
    };
    if (meaning.is === 'object' && meaning.object) {
      this.noteObject(name, meaning.object, add);
    } else if (meaning.is === 'field') {
      add('field', meaning.table, { name: foldCase(meaning.field.name), id: meaning.field.id });
    } else if (meaning.is === 'function' && place) {
      this.identities.set(place, known);
      if (!meaning.function.local) {
        const kept = this.reasonToKeep(meaning.function, place);
        add('function', meaning.object, { name: foldCase(meaning.function.name), kept });
      }
    }
  }

  /** Its number and its name both declare it; the name is what gets marked, unless there is none. */
  private noteObject(
    { start }: Binding,
    object: ObjectDeclaration,
    add: (kind: 'object', self: ObjectDeclaration, more: Pick<DeclaredThing, 'name' | 'id' | 'kept'>) => void,
  ) {
    const place = this.routines.objectAround(start);
    if (!place) {
      return;
    }
    this.identities.set(place, `object ${object.type} ${object.id}`);
    const isNumber = object.name !== '' && start !== object.at;
    if (isNumber || object.type === 'MenuSuite') {
      return; // nothing in C/AL can name a menu
    }
    add('object', object, { name: foldCase(object.name), id: object.id, kept: this.reasonToKeepObject(object, place) });
  }

  private reasonToKeep(
    { attributes = [], parameters, publishes }: FunctionDeclaration,
    place: Placed,
  ): DeclaredReason | undefined {
    if (publishes) {
      return 'publisher';
    }
    const object = this.routines.around(place.start)?.object;
    if (object && isRunByPlatform(this.doc, { place, object })) {
      return 'platform';
    }
    if (attributes.some((attribute) => foldCase(attribute) === 'external')) {
      return 'external';
    }
    return parameters.some(({ type }) => foldCase(type) === 'notification') ? 'notification' : undefined;
  }

  /** Whoever runs one of its functions needs the object too. */
  private reasonToKeepObject(object: ObjectDeclaration, place: Placed): DeclaredReason | undefined {
    for (const declaration of object.functions) {
      const routine = this.routines.around(declaration.at);
      const kept = routine?.object === place ? this.reasonToKeep(declaration, routine.place) : undefined;
      if (kept) {
        return kept;
      }
    }
    return undefined;
  }

  // ---- what is used

  private use(name: Binding, place: Placed | undefined) {
    this.noteDoubt(name);
    const isOnlyNamed = place ? place.node.kind === SyntaxKind.Permissions : name.reason === 'global';
    if (name.meaning.is === 'object' && isOnlyNamed) {
      this.add(this.named, name, name.start);
      return;
    }
    const isOpen = name.reason === 'global' || unproven(name);
    for (const meant of isOpen ? [name, ...hiddenBy(name)] : [name]) {
      this.add(this.used, meant, name.start);
      if (meant.meaning.is === 'variable') {
        this.useType(meant.meaning.variable.type, name.start);
      }
    }
  }

  private add(to: Set<string>, meant: Pick<Bound, 'meaning' | 'type'>, from: number) {
    const known = identity(meant);
    const { is } = meant.meaning;
    if (typeof known !== 'string' || !(is === 'object' || is === 'field' || is === 'function')) {
      return;
    }
    // What stands in a thing is no use of it.
    const around = is === 'function' ? this.routines.around(from)?.place : this.routines.objectAround(from);
    if (!around || this.identities.get(around) !== known) {
      to.add(known);
    }
  }

  /** Whoever does something with a variable uses the object that is its type. */
  private useType(type: Type, from: number) {
    const objectType = OBJECT_KINDS[foldCase(type.kind)];
    if (!objectType) {
      return;
    }
    if (type.id === undefined) {
      this.doubtful.add(foldCase(type.object ?? ''));
      return;
    }
    const object = `object ${objectType} ${type.id}`;
    const around = this.routines.objectAround(from);
    if (!around || this.identities.get(around) !== object) {
      this.used.add(object);
    }
  }

  private noteDoubt(name: Binding) {
    const { meaning, reason, unsure } = name;
    // The object before the dot is missing, so what stands behind it belongs to that one.
    const isOfMissing =
      reason === 'member' && meaning.is === 'unknown' && meaning.why !== 'text' && meaning.missing?.id !== undefined;
    const isUnknown = meaning.is === 'unknown' || meaning.is === 'no member' || unsure !== undefined;
    if (isUnknown && !isOfMissing) {
      this.doubtful.add(foldCase(this.doc.text.slice(name.start, name.end).replace(/^"|"$/g, '')));
    }
  }

  /** Both tables: that of the record before the dot, and that of the argument. */
  private noteCopies(names: readonly Binding[]) {
    names.forEach(({ meaning, end }, index) => {
      if (meaning.is !== 'platform function' || meaning.function.name !== 'TRANSFERFIELDS') {
        return;
      }
      const given = names.slice(index + 1).find(({ start }) => start > end)?.type;
      for (const table of [meaning.table, given?.kind === 'Record' ? given.id : undefined]) {
        if (table !== undefined) {
          this.copied.add(table);
        }
      }
    });
  }

  private noteLiterals(code: string) {
    addAll(this.numbers, (code.match(NUMBERS) ?? []).map(Number));
    addAll(
      this.fieldNumbers,
      [...code.matchAll(FIELD_NUMBERS)].map(([, number]) => Number(number)),
    );
    addAll(
      this.texts,
      [...code.matchAll(TEXTS)].map(([, text]) => foldCase(text)),
    );
  }
}

function addAll<T>(to: Set<T>, items: Iterable<T>) {
  for (const item of items) {
    to.add(item);
  }
}
