import { type FieldDeclaration, type FunctionDeclaration, type ObjectDeclaration, unquoted } from './declarations.ts';
import { type Placed, childrenOf } from './document.ts';
import { K, isTrivia } from './kinds.ts';
import {
  type PlatformFunction,
  type TriggerEvent,
  fold,
  hasStatics,
  optionTypes,
  platformFunction,
  platformFunctions,
  platformMethod,
  platformMethods,
  platformOption,
  staticOwners,
  systemTable,
  systemTableNamed,
} from './platform.ts';
import { OBJECT_KINDS, type Type, UNKNOWN, typeOf } from './types.ts';

/** The objects that are known. System tables need not be in it (OBJ-015). */
export interface Workspace {
  object(type: string, id: number): ObjectDeclaration | undefined;
  named(type: string, name: string): ObjectDeclaration | undefined;
}
export interface Variable {
  name: string;
  type: Type;
  at: number;
  scope: 'local' | 'parameter' | 'return value' | 'global' | 'data item' | 'element' | 'system';
  byReference?: boolean /** The type as it is written. */;
  written?: string /** The texts of a text constant. */;
  constant?: Placed;
}

/** Why a name means what it does (RES-001). `member` stands behind a dot, `argument` is a field that a function takes by name (EXP-030). */
export type Reason = 'with' | 'local' | 'implicit record' | 'global' | 'platform' | 'member' | 'argument';
/** Three results, never two: something, `unknown` when we cannot see enough, and `no member` when we can and it is not there. */
export type Meaning =
  | { is: 'variable'; variable: Variable }
  | { is: 'field'; table: ObjectDeclaration; field: FieldDeclaration }
  | { is: 'function'; object: ObjectDeclaration; function: FunctionDeclaration }
  | {
      is: 'platform function';
      function: PlatformFunction;
      owner: string /** The number of the table, when it is called on a record. */;
      table?: number;
    }
  | { is: 'option'; name: string; ordinal: number /** The field or variable whose option it is. */; of?: Meaning }
  | { is: 'trigger event'; event: TriggerEvent; type: string; id?: number; object?: ObjectDeclaration }
  | { is: 'object'; type: string; object?: ObjectDeclaration; name: string; id?: number }
  | {
      is: 'column' | 'control';
      name: string;
      at: number;
      type: Type /** The query that has the column. */;
      object?: ObjectDeclaration /** Declared in `LABELS` of a report. */;
      label?: true;
    }
  | { is: 'word' } // DATABASE, a platform option type and the like: they only introduce what follows
  | { is: 'unknown'; why: 'table' | 'object' | 'type' | /** The rules leave it open. */ 'rule'; missing?: Type }
  | { is: 'no member'; of: string };
export interface Bound {
  meaning: Meaning;
  reason: Reason;
  type: Type /** What the name would mean if it did not mean this; also shown where the order is not proven (OQ-14). */;
  hides?: Bound;
  /** The operand of the WITH that it was found through, as it is written. */ through?: string /** It belongs to a record that is declared as temporary. */;
  temporary?: true;
  /** A scope before this one could not be seen, and might have the name as well (RES-004). */ unsure?: Meaning;
}
export interface Binding extends Bound {
  start: number;
  end: number /** The name is given here, and not used. */;
  declares?: boolean /** What it names gets a new value here (STM-020). */;
  writes?: boolean;
}

/** What may stand at one place of the code, for completion: names in the order of RES-001 with their meaning, or every object of a type. */
export interface Offer {
  after: 'nothing' | 'dot' | 'colons' | 'argument';
  names: (Bound & { name: string })[];
  objects?: string /** An object whose names belong here could not be seen (RES-004). */;
  unseen?: boolean;
}

/** What the code of one function or trigger can see. */
export interface Scope {
  object: ObjectDeclaration;
  locals: Map<string, Variable>;
  globals: Map<string, Variable>;
  /** `Rec`, or the record of the data item, whose members need no name in front of them (OBJ-002, OBJ-032). */
  implicit?: Type;
  /** Records around it, of which nobody knows whether their members can be named alone (OQ-22). */
  around?: Type[];
  /** Records whose name nobody knows, because it is that of a table that is not here (OBJ-030). Any name could be theirs. */
  nameless?: Type[];
  /** Named controls, for `CurrPage.Name`. */
  controls?: Map<string, { name: string; at: number; part?: number }>;
}

const OBJECT_WORDS: Record<string, string | undefined> = {
  __proto__: null!,
  database: 'Table',
  codeunit: 'Codeunit',
  page: 'Page',
  report: 'Report',
  xmlport: 'XMLport',
  query: 'Query',
};
export const bound = (meaning: Meaning, reason: Reason, type: Type = UNKNOWN): Bound => ({ meaning, reason, type });
/** Words that may stand before a platform function (RES-002, RES-005). */
const PREFIXES = new Set(['system', 'dialog', 'file']);
const introduces = (word: string) =>
  !!OBJECT_WORDS[fold(word)] || PREFIXES.has(fold(word)) || !!platformOption(word) || hasStatics(word);
/** Nobody has shown which of two names wins (OQ-14, OQ-18, OQ-20). `called`: parentheses follow. */
export const unproven = ({ reason: r, hides: h }: Bound, called: boolean): boolean =>
  !!h &&
  ((r === 'with' && h.reason === 'local') ||
    (r === 'implicit record' && h.reason === 'global') ||
    (h.meaning.is === 'platform function' && (r === 'member' || (r !== 'local' && r !== 'global' && called))));
/** What an object declares, by name; the first of a name counts. */
interface Named {
  fields: Map<string, FieldDeclaration>;
  functions: Map<string, FunctionDeclaration>;
  columns: Map<string, ObjectDeclaration['columns'][number]>;
}
const indexed = new WeakMap<ObjectDeclaration, Named>();
export function named(o: ObjectDeclaration): Named {
  let n = indexed.get(o);
  if (!n) {
    const by = <T extends { name: string }>(list: T[]) => {
      const m = new Map<string, T>();
      for (const x of list) {
        if (!m.has(fold(x.name))) {
          m.set(fold(x.name), x);
        }
      }
      return m;
    };
    indexed.set(o, (n = { fields: by(o.fields), functions: by(o.functions), columns: by(o.columns) }));
  }
  return n;
}
/** The object that a type names. The text that is open is newer than the index. */
export function findObject(workspace: Workspace, self: ObjectDeclaration, type: Type): ObjectDeclaration | undefined {
  const kind = OBJECT_KINDS[fold(type.kind)];
  if (!kind) {
    return undefined;
  }
  if (type.id === self.id && kind === self.type) {
    return self;
  }
  if (type.id !== undefined) {
    return workspace.object(kind, type.id) ?? (kind === 'Table' ? systemTable(type.id) : undefined);
  }
  if (type.object === undefined) {
    return undefined;
  }
  if (kind === self.type && fold(type.object) === fold(self.name)) {
    return self;
  }
  return workspace.named(kind, type.object) ?? (kind === 'Table' ? systemTableNamed(type.object) : undefined);
}
const isName = (p: Placed) => p.node.kind === K.Ident || p.node.kind === K.QuotedIdent;

/** Gives every name in a piece of code its meaning. The text may be a whole object or a listing. */
export class Binder {
  private readonly workspace: Workspace;
  private readonly text: string;
  private readonly scope: Scope;
  private readonly withs: Type[] = [];
  private readonly operands: string[] = [];
  readonly found: Binding[] = [];
  /** The name that says what the last name or chain of names stands for: `Amount` in `Rec.Amount`. */
  private last?: Binding;
  /** Where somebody is writing a name, and what could stand there. The name itself may be anything. */
  wanted = -1;
  offer?: Offer;

  constructor(workspace: Workspace, text: string, scope: Scope) {
    this.workspace = workspace;
    this.text = text;
    this.scope = scope;
  }

  private slice(p: Placed) {
    return this.text.slice(p.start, p.start + p.node.width);
  }
  private put(p: Placed, b: Bound): Type {
    this.found.push({ ...b, start: p.start, end: p.start + p.node.width });
    return b.type;
  }

  // ---- objects

  private object(type: Type) {
    return findObject(this.workspace, this.scope.object, type);
  }

  // ---- names

  /** A member of a value, or undefined when it certainly has none of this name (RES-010, RES-011). */
  private member(type: Type, name: string, reason: Reason): Bound | undefined {
    const key = fold(name);
    const owner = this.object(type);
    const own = owner === this.scope.object;
    const found: Bound[] = [];
    if (owner) {
      const field = type.kind === 'Record' && named(owner).fields.get(key);
      if (field) {
        found.push(bound({ is: 'field', table: owner, field }, reason, typeOf(field.type, field.options)));
      }
      const f = type.kind !== 'TestPage' && named(owner).functions.get(key);
      if (f && (own || !f.local)) {
        found.push(bound({ is: 'function', object: owner, function: f }, reason, typeOf(f.returns)));
      }
      const c = named(owner).columns.get(key);
      if (c) {
        found.push(bound({ is: 'column', name: c.name, at: c.at, type: UNKNOWN, object: owner }, reason));
      }
    }
    const method =
      platformMethod(type.kind, name) ??
      (type.kind === 'Codeunit' ? platformMethod('Codeunit', name, 'static') : undefined);
    if (method) {
      found.push(
        bound(
          {
            is: 'platform function',
            function: method,
            owner: type.kind,
            ...(type.kind === 'Record' && { table: owner?.id ?? type.id }),
          },
          reason,
          typeOf(method.signatures[0]?.returns?.type ?? ''),
        ),
      );
    }
    if (found.length > 1) {
      found[0].hides = found[1];
    }
    if (found.length && type.temporary) {
      found[0].temporary = true;
    }
    if (found.length) {
      return found[0];
    }
    if (OBJECT_KINDS[fold(type.kind)] && !owner) {
      return bound({ is: 'unknown', why: type.kind === 'Record' ? 'table' : 'object', missing: type }, reason);
    }
    // Members of .NET types and of test pages are not visible from here (RES-013).
    if (type.kind !== 'Record' && type.kind !== 'Codeunit') {
      return bound({ is: 'unknown', why: 'type' }, reason);
    }
    return undefined;
  }

  /** A name on its own, by the order of RES-001. */
  lookup(name: string, withs = this.withs.length): Bound | undefined {
    const key = fold(name);
    const { scope } = this;
    const steps: (() => Bound | undefined)[] = [];
    for (let i = withs - 1; i >= 0; i--) {
      steps.push(() => {
        const b = this.member(this.withs[i], name, 'with');
        if (b) {
          b.through = this.operands[i];
        }
        return b;
      });
    }
    steps.push(() => {
      const v = scope.locals.get(key);
      return v && bound({ is: 'variable', variable: v }, 'local', v.type);
    });
    if (scope.implicit) {
      steps.push(() => this.member(scope.implicit!, name, 'implicit record'));
    }
    for (const type of scope.around ?? []) {
      steps.push(
        () => this.member(type, name, 'implicit record') && bound({ is: 'unknown', why: 'rule' }, 'implicit record'),
      );
    }
    steps.push(() => {
      const v = scope.globals.get(key);
      return v && bound({ is: 'variable', variable: v }, 'global', v.type);
    });
    steps.push(() => {
      const f = named(scope.object).functions.get(key);
      return f && bound({ is: 'function', object: scope.object, function: f }, 'global', typeOf(f.returns));
    });
    steps.push(() => {
      const f = platformFunction(name);
      return (
        f &&
        bound(
          { is: 'platform function', function: f, owner: '' },
          'platform',
          typeOf(f.signatures[0]?.returns?.type ?? ''),
        )
      );
    });
    let first: Bound | undefined;
    let unseen: Bound | undefined;
    for (const step of steps) {
      const b = step();
      if (!b) {
        continue;
      }
      if (b.meaning.is === 'unknown') {
        if (!first) {
          unseen ??= b;
        }
      } else if (first) {
        if (
          first.meaning.is === 'function' &&
          b.meaning.is === 'function' &&
          first.meaning.function === b.meaning.function
        ) {
          continue;
        }
        first.hides = b;
        break;
      } // a table's own function is found twice
      else {
        first = b;
        if (b.hides) {
          break;
        }
      }
    }
    if (scope.nameless && (!first || first.reason === 'platform')) {
      unseen ??= bound({ is: 'unknown', why: 'table', missing: scope.nameless[0] }, 'global');
    }
    if (first && unseen) {
      first.unsure = unseen.meaning;
    }
    return first ?? unseen;
  }

  // ---- what could stand here instead (F-CMP). Each name is looked up like one that is written, so that both agree (Q-COR-5)

  private offers(
    place: Placed,
    after: Offer['after'],
    names: () => Iterable<string>,
    find: (name: string) => Bound | undefined,
  ) {
    if (place.start !== this.wanted) {
      return;
    }
    const seen = new Set<string>();
    const found: Offer['names'] = [];
    this.unseen = false;
    for (const name of names()) {
      const key = fold(name);
      if (!name || seen.has(key)) {
        continue;
      }
      seen.add(key);
      const b = find(name);
      if (b && b.meaning.is !== 'unknown' && b.meaning.is !== 'no member') {
        found.push({ ...b, name });
      }
    }
    this.offer = { after, names: found, unseen: this.unseen };
  }
  private unseen = false;
  private *namesOf(type: Type): Generator<string> {
    if (type.kind === 'CurrPage') {
      for (const c of this.scope.controls?.values() ?? []) {
        yield c.name;
      }
      for (const f of this.scope.object.functions) {
        yield f.name;
      }
      yield* platformMethods('Page');
      return;
    }
    if (type.kind === 'Part') {
      yield 'PAGE';
      return;
    }
    const owner = this.object(type);
    if (!owner && OBJECT_KINDS[fold(type.kind)]) {
      this.unseen = true;
    }
    if (owner) {
      for (const list of [type.kind === 'Record' ? owner.fields : [], owner.functions, owner.columns]) {
        for (const x of list) {
          yield x.name;
        }
      }
    }
    yield* platformMethods(type.kind);
    if (type.kind === 'TestPage') {
      yield 'FILTER';
    }
    if (type.kind === 'Codeunit') {
      yield* platformMethods('Codeunit', 'static');
    }
  }
  private *names(): Generator<string> {
    const { scope } = this;
    for (const type of this.withs.toReversed()) {
      yield* this.namesOf(type);
    }
    for (const v of scope.locals.values()) {
      yield v.name;
    }
    if (scope.implicit) {
      yield* this.namesOf(scope.implicit);
    }
    for (const v of scope.globals.values()) {
      yield v.name;
    }
    for (const f of scope.object.functions) {
      yield f.name;
    }
    yield* platformFunctions();
    for (const word of [...Object.keys(OBJECT_WORDS), ...PREFIXES]) {
      yield word.toUpperCase();
    }
    yield* staticOwners();
    yield* optionTypes();
  }
  private static readonly introducing = bound({ is: 'word' }, 'platform');

  // ---- code

  /** Reads statements and expressions; gives the type of an expression. */
  code(place: Placed): Type {
    const { kind } = place.node;
    if (kind === K.Ident || kind === K.QuotedIdent) {
      return this.name(place);
    }
    if (kind === K.Postfix) {
      return this.postfix(place);
    }
    if (kind === K.WithStatement) {
      this.with(place);
      return UNKNOWN;
    }
    let only: Type = UNKNOWN;
    let target = kind === K.Assignment || kind === K.ForStatement || kind === K.ForEachStatement;
    let compares = kind === K.Comparison || kind === K.Assignment;
    for (const c of childrenOf(place)) {
      if (c.node.kind >= K.PlusAssign && c.node.kind <= K.SlashAssign) {
        compares = false; // an amount
      } else if (c.node.children || isName(c)) {
        this.last = undefined;
        only = this.code(c);
        if (target && this.last) {
          (this.last as Binding).writes = true;
        }
        target = false;
      } else if (compares && c.node.kind === K.Integer) {
        this.ordinal(c, only);
      }
    }
    return kind === K.Parenthesized ? only : UNKNOWN;
  }
  /** `Kind = 1`: the member behind the number (F-HOV-5). */
  private ordinal(place: Placed, type: Type) {
    const n = Number(this.slice(place));
    if (type.kind === 'Option' && type.options && n < type.options.length) {
      this.put(
        place,
        bound({ is: 'option', name: type.options[n], ordinal: n, of: this.last?.meaning }, 'member', type),
      );
    }
  }
  private with(place: Placed) {
    let opened = false;
    for (const c of childrenOf(place)) {
      if (!c.node.children && !isName(c)) {
        continue;
      }
      const type = this.code(c);
      if (!opened) {
        this.withs.push(type);
        this.operands.push(this.slice(c));
        opened = true;
      }
    }
    if (opened) {
      this.withs.pop();
      this.operands.pop();
    }
  }
  private name(place: Placed): Type {
    this.offers(
      place,
      'nothing',
      () => this.names(),
      (name) => {
        const b = this.lookup(name);
        return b && b.meaning.is !== 'unknown' ? b : introduces(name) ? Binder.introducing : undefined;
      },
    );
    const written = this.slice(place);
    const b = this.lookup(unquoted(written));
    if (b) {
      const type = this.put(place, b);
      this.last = this.found[this.found.length - 1];
      return type;
    }
    if (place.node.kind === K.Ident && (fold(written) === 'break' /* STM-040 */ || introduces(written))) {
      return this.put(place, bound({ is: 'word' }, 'platform'));
    }
    return this.put(place, bound({ is: 'no member', of: '' }, 'global'));
  }

  private postfix(place: Placed): Type {
    const parts = [...childrenOf(place)].filter((p) => !isTrivia(p.node.kind));
    const [first, ...rest] = parts;
    let type: Type;
    let last: Binding | undefined;
    let receiver: Type | undefined;
    if (!isName(first)) {
      type = this.code(first);
    } else {
      const written = this.slice(first);
      const statics = first.node.kind === K.Ident && this.introduces(written, rest[0]);
      if (statics) {
        this.put(first, bound({ is: 'word' }, 'platform'));
        type = this.behindWord(written, rest.shift()!);
        last = this.found[this.found.length - 1];
      } else {
        type = this.name(first);
        last = this.found[this.found.length - 1];
      }
      // A function that is called without its record takes field names of the record it was found in.
      if (last.reason === 'with') {
        receiver = this.withs.findLast((w) => this.member(w, unquoted(written), 'with') !== undefined);
      } else if (last.reason === 'implicit record') {
        receiver = this.scope.implicit;
      }
    }
    for (const p of rest) {
      if (p.node.kind === K.Member) {
        receiver = type;
        for (const c of childrenOf(p)) {
          if (isName(c)) {
            type = this.memberAt(type, c);
            last = this.found[this.found.length - 1];
          }
        }
      } else if (p.node.kind === K.OptionAccess) {
        type = this.option(type, p, last?.meaning);
      } else if (p.node.kind === K.Index) {
        this.code(p);
        type = type.array ? { ...type, array: false } : { kind: 'Char' };
      } else if (p.node.kind === K.Arguments) {
        this.arguments(p, last, receiver);
      } else {
        this.code(p);
      }
    }
    this.last = last;
    return type;
  }
  private memberAt(type: Type, place: Placed): Type {
    this.offers(
      place,
      'dot',
      () => this.namesOf(type),
      (name) => this.behindDot(type, name),
    );
    return this.put(place, this.behindDot(type, unquoted(this.slice(place))));
  }
  private behindDot(type: Type, name: string): Bound {
    if (type.kind === 'CurrPage') {
      const control = this.scope.controls?.get(fold(name));
      if (control) {
        return bound({ is: 'control', name: control.name, at: control.at, type: UNKNOWN }, 'member', {
          kind: 'Part',
          id: control.part,
        });
      }
      const method = platformMethod('Page', name);
      const own = named(this.scope.object).functions.get(fold(name));
      if (own) {
        return bound({ is: 'function', object: this.scope.object, function: own }, 'member', typeOf(own.returns));
      }
      return method
        ? bound({ is: 'platform function', function: method, owner: 'Page' }, 'member')
        : bound({ is: 'unknown', why: 'type' }, 'member');
    }
    if (type.kind === 'Part' && fold(name) === 'page') {
      return bound({ is: 'word' }, 'member', type.id === undefined ? UNKNOWN : { kind: 'Page', id: type.id });
    }
    // The filter of a test page, or of a part of one, takes fields by name.
    if (fold(name) === 'filter' && (!type.kind || type.kind === 'TestPage')) {
      return bound(type.kind ? { is: 'word' } : { is: 'unknown', why: 'type' }, 'member', { kind: 'TestPage Filter' });
    }
    if (!type.kind || type.kind === 'Part') {
      return bound({ is: 'unknown', why: 'type' }, 'member');
    }
    return this.member(type, name, 'member') ?? bound({ is: 'no member', of: type.kind }, 'member');
  }

  /** `DATABASE::…`, `PAGE.RUN(…)`, `SYSTEM.EVALUATE(…)`, `TEXTENCODING::UTF8`: unless a variable of that name is meant (RES-022). */
  private introduces(word: string, next: Placed | undefined): boolean {
    if (!next) {
      return false;
    }
    const known = this.lookup(word);
    if (next.node.kind === K.OptionAccess) {
      return (!!OBJECT_WORDS[fold(word)] || !!platformOption(word)) && known?.type.kind !== 'Option';
    }
    return (
      next.node.kind === K.Member &&
      (hasStatics(word) || PREFIXES.has(fold(word))) &&
      (!known || known.meaning.is === 'platform function')
    );
  }
  /** The one name after such a word. What follows it is read like any other member. */
  private behindWord(word: string, p: Placed): Type {
    const name = [...childrenOf(p)].find(isName);
    if (!name) {
      this.code(p);
      return UNKNOWN;
    }
    const written = unquoted(this.slice(name));
    if (p.node.kind === K.OptionAccess) {
      const of = OBJECT_WORDS[fold(word)];
      if (of && name.start === this.wanted) {
        this.offer = { after: 'colons', names: [], objects: of };
      }
      if (!of) {
        return this.member0(platformOption(word)!.values, written, name);
      }
      const object = this.object({ kind: of === 'Table' ? 'Record' : of, object: written });
      return this.put(
        name,
        bound({ is: 'object', type: of, object, name: written, id: object?.id }, 'member', { kind: 'Integer' }),
      );
    }
    const find = (written: string): Bound => {
      const f = PREFIXES.has(fold(word)) ? platformFunction(written) : platformMethod(word, written, 'static');
      return f
        ? bound(
            { is: 'platform function', function: f, owner: word },
            'member',
            typeOf(f.signatures[0]?.returns?.type ?? ''),
          )
        : bound({ is: 'unknown', why: 'type' }, 'member');
    };
    this.offers(
      name,
      'dot',
      () => (PREFIXES.has(fold(word)) ? platformFunctions() : platformMethods(word, 'static')),
      find,
    );
    return this.put(name, find(written));
  }
  private option(type: Type, place: Placed, of?: Meaning): Type {
    const name = [...childrenOf(place)].find(isName);
    if (!name) {
      return type;
    }
    if (!type.options) {
      this.put(name, bound({ is: 'unknown', why: 'type' }, 'member'));
      return type;
    }
    this.member0(type.options, unquoted(this.slice(name)), name, of);
    return type;
  }
  private member0(values: string[], name: string, place: Placed, of?: Meaning): Type {
    // Two members may have one name; the first one is meant.
    this.offers(
      place,
      'colons',
      () => values,
      (v) => {
        const ordinal = values.indexOf(v);
        return bound({ is: 'option', name: v, ordinal, of }, 'member', { kind: 'Option', options: values });
      },
    );
    const ordinal = values.findIndex((v) => fold(v.trim()) === fold(name.trim()));
    // A member that the list does not have may still compile (OQ-10).
    return this.put(
      place,
      bound(
        ordinal < 0 ? { is: 'unknown', why: 'type' } : { is: 'option', name: values[ordinal], ordinal, of },
        'member',
        { kind: 'Option', options: values },
      ),
    );
  }

  /** Where a platform function takes a field, its name belongs to the record before the dot (EXP-030). */
  private arguments(place: Placed, called: Binding | undefined, receiver: Type | undefined) {
    const meaning = called?.meaning;
    const known = meaning?.is === 'platform function' ? meaning.function : undefined;
    // A receiver that is not known may be a record: `Ghost.SETRANGE("No.")` (RES-004).
    const perhaps =
      meaning?.is === 'unknown' && !receiver?.kind
        ? platformMethod('Record', unquoted(this.text.slice(called!.start, called!.end)))
        : undefined;
    const params = (known ?? perhaps)?.signatures[0]?.params ?? [];
    let n = 0;
    let before: Type = UNKNOWN;
    let record: Type = UNKNOWN;
    // `PAGE.RUN(21)`, `RecRef.OPEN(18)`: the object behind the number (RES-020).
    const runs =
      known?.form === 'static'
        ? OBJECT_WORDS[fold(known.owners[0])]
        : known?.name === 'OPEN' && known.owners[0] === 'RecordRef'
          ? 'Table'
          : undefined;
    for (const c of childrenOf(place)) {
      if (c.node.kind === K.Comma) {
        n++;
        record = before;
        continue;
      }
      if (runs && n === 0 && c.node.kind === K.Integer && this.slice(c) !== '0') {
        const type: Type = { kind: runs === 'Table' ? 'Record' : runs, id: Number(this.slice(c)) };
        const object = this.object(type);
        this.put(
          c,
          bound({ is: 'object', type: runs, object, name: object?.name ?? '', id: type.id }, 'argument', type),
        );
        continue;
      }
      if (!c.node.children && !isName(c)) {
        continue;
      }
      const wanted = params[Math.min(n, params.length - 1)];
      const taken = wanted?.type === 'Field' || (receiver?.kind === 'Query' && wanted?.name === 'Column'); // EXP-033
      // The second field of COPYFILTER belongs to the surrounding code (EXP-032); the catalog writes it `ToRecord.ToField`.
      const field = taken && !wanted.name.includes('.') && (n < params.length || wanted.repeats);
      if (!field || !isName(c) || (known && !receiver)) {
        before = this.code(c);
        if (!isName(c)) {
          continue;
        }
        const last = this.found[this.found.length - 1];
        // A function that is not known may take a field by name.
        if (meaning?.is === 'unknown' && last.meaning.is === 'no member') {
          last.meaning = meaning;
        }
        // `PAGE.RUN(0,Rec,Field)`: in every such call we know, the field is of that record and of the surrounding one (OQ-21).
        else if (field && !(last.meaning.is === 'field' && last.meaning.table === this.object(record))) {
          last.meaning = { is: 'unknown', why: 'rule' };
          last.hides = undefined;
        }
        continue;
      }
      if (!perhaps) {
        this.offers(
          c,
          'argument',
          () => {
            const o = this.object(receiver!);
            this.unseen = !o;
            return (receiver!.kind === 'Query' ? o?.columns : o?.fields)?.map((f) => f.name) ?? [];
          },
          (name) => {
            const b = this.member(receiver!, name, 'argument');
            return b?.meaning.is === 'field' || b?.meaning.is === 'column' ? b : undefined;
          },
        );
      }
      if (perhaps) {
        this.put(c, bound({ is: 'unknown', why: 'table' }, 'argument'));
        continue;
      }
      const m = this.member(receiver!, unquoted(this.slice(c)), 'argument');
      this.put(
        c,
        m && (m.meaning.is === 'field' || m.meaning.is === 'column' || m.meaning.is === 'unknown')
          ? m
          : bound({ is: 'no member', of: receiver!.kind }, 'argument'),
      );
    }
  }
}
