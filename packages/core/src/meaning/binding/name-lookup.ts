import { type Bound, type Meaning, type Reason, type Scope, type Workspace, bound } from './binding.ts';
import { hiddenBy } from './call-forms.ts';
import type { FunctionDeclaration, ObjectDeclaration } from '../../declarations/declarations.ts';
import { isFunctionPrefix } from './introducing-words.ts';
import { findObject, declaredNamesOf } from './object-lookup.ts';
import { type PlatformFunction, platformFunction, platformMethod } from '../../platform/platform.ts';
import { OBJECT_KINDS, type Type, UNKNOWN, typeOf } from '../../platform/types.ts';
import { foldCase } from '../../text/fold-case.ts';

/** The record of a WITH statement around the code. */
interface WithOperand {
  type: Type;
  written: string;
}

/** Which of several types it is depends on the arguments, as in `ABS`; `SameAsField` is none. */
function resultOf(called: PlatformFunction): Type {
  const written = called.signatures[0]?.returns?.type ?? '';
  const isText = /^(?:Text|Code)\b/.test(written);
  return written === 'SameAsField' || (written.includes('|') && !isText) ? UNKNOWN : typeOf(written);
}

const isSameFunction = ({ meaning: a }: Bound, { meaning: b }: Bound) =>
  a.is === 'function' && b.is === 'function' && a.function === b.function;

/** What one name means at the place that the binder has reached. Only the binder asks here, so that there is one answer (Q-COR-5). */
export class NameLookup {
  /** The innermost is the last. */
  readonly withs: WithOperand[] = [];
  readonly scope: Scope;
  private readonly workspace: Workspace;
  /** Completion asks for thousands of names of the same few objects. */
  private readonly partlyKnown = new Map<ObjectDeclaration, boolean>();

  constructor(workspace: Workspace, scope: Scope) {
    this.workspace = workspace;
    this.scope = scope;
  }

  object(type: Type): ObjectDeclaration | undefined {
    return findObject(this.workspace, this.scope.object, type);
  }

  /** Its type names an object that is not here (RES-004). */
  isUnseen(type: Type): boolean {
    return OBJECT_KINDS[foldCase(type.kind)] !== undefined && !this.object(type);
  }

  /** A name on its own, by the order of RES-001. */
  alone(name: string): Bound | undefined {
    const { first, unseenBefore } = this.firstMeaning(name);
    const unseen = unseenBefore ?? this.namelessRecord(first);
    if (first && unseen) {
      first.unsure = unseen.meaning;
    }
    return first ?? unseen;
  }

  /** Two versions of an object, or a text with errors: what it seems to lack may be there after all (SEM-100). */
  private isPartlyKnown(object: ObjectDeclaration): boolean {
    let isPartly = this.partlyKnown.get(object);
    if (isPartly === undefined) {
      const isOwn = object === this.scope.object;
      isPartly = !!object.damaged || (!isOwn && !!this.workspace.isDoubled?.(object));
      this.partlyKnown.set(object, isPartly);
    }
    return isPartly;
  }

  private function(object: ObjectDeclaration, declared: FunctionDeclaration, reason: Reason): Bound {
    const found = bound({ is: 'function', object, function: declared }, reason, typeOf(declared.returns));
    return this.isPartlyKnown(object) ? { ...found, mayDiffer: true } : found;
  }

  /** The first scope that has the name, with the next ones that it hides; and the first scope before it that could not be seen. */
  private firstMeaning(name: string): { first?: Bound; unseenBefore?: Bound } {
    let first: Bound | undefined;
    let last: Bound | undefined;
    let unseenBefore: Bound | undefined;
    for (const candidate of this.candidates(name)) {
      if (candidate.meaning.is === 'unknown') {
        unseenBefore ??= first ? undefined : candidate;
        continue;
      }
      // A table's own function is found twice: through its record and as a global.
      if (first && isSameFunction(first, candidate)) {
        continue;
      }
      if (last) {
        last.hides = candidate;
      }
      first ??= candidate;
      last = hiddenBy(candidate).at(-1) ?? candidate;
    }
    return { first, unseenBefore };
  }

  /** A record without a known name could have any, so only what the user declared is certain. */
  private namelessRecord(first: Bound | undefined): Bound | undefined {
    const { nameless } = this.scope;
    return nameless && (!first || first.reason === 'platform')
      ? bound({ is: 'unknown', why: 'table', missing: nameless[0] }, 'global')
      : undefined;
  }

  private *candidates(name: string): Generator<Bound> {
    const { scope } = this;
    const key = foldCase(name);
    for (let i = this.withs.length - 1; i >= 0; i--) {
      const { type, written } = this.withs[i];
      const member = this.member(type, name, 'with');
      if (member) {
        for (const found of [member, ...hiddenBy(member)]) {
          found.through = written;
        }
        yield member;
      }
    }
    const local = scope.locals.get(key);
    if (local) {
      yield bound({ is: 'variable', variable: local }, 'local', local.type);
    }
    yield* this.implicitMembers(name);
    const global = scope.globals.get(key);
    if (global) {
      yield bound({ is: 'variable', variable: global }, 'global', global.type);
    }
    const own = declaredNamesOf(scope.object).functions.get(key);
    if (own) {
      yield this.function(scope.object, own, 'global');
    }
    const platform = platformFunction(name);
    if (platform) {
      yield bound({ is: 'platform function', function: platform, owner: '' }, 'platform', resultOf(platform));
    }
  }

  private *implicitMembers(name: string): Generator<Bound> {
    const { implicit, around } = this.scope;
    const member = implicit && this.member(implicit, name, 'implicit record');
    if (member) {
      yield member;
    }
    for (const type of around ?? []) {
      if (this.member(type, name, 'implicit record')) {
        yield bound({ is: 'unknown', why: 'rule' }, 'implicit record');
      }
    }
  }

  /** A member of a value, or undefined when it certainly has none of this name (RES-010, RES-011). */
  member(type: Type, name: string, reason: Reason): Bound | undefined {
    const owner = this.object(type);
    const found = owner ? this.declaredMembers(owner, type, { name, reason }) : [];
    const method =
      platformMethod(type.kind, name) ??
      (type.kind === 'Codeunit' ? platformMethod('Codeunit', name, 'static') : undefined);
    if (method) {
      const table = type.kind === 'Record' ? { table: owner?.id ?? type.id } : {};
      const meaning: Meaning = { is: 'platform function', function: method, owner: type.kind, ...table };
      const meant = bound(meaning, reason, resultOf(method));
      // An object that is not here may have a function of its own with this name.
      const isObject = OBJECT_KINDS[foldCase(type.kind)] !== undefined;
      found.push(isObject && (!owner || this.isPartlyKnown(owner)) ? { ...meant, mayDiffer: true } : meant);
    }
    if (!found.length) {
      return this.missingMember(type, owner, reason);
    }
    for (const [i, member] of found.entries()) {
      member.hides = found[i + 1];
      if (type.temporary) {
        member.temporary = true;
      }
    }
    return found[0];
  }

  private declaredMembers(owner: ObjectDeclaration, type: Type, wanted: { name: string; reason: Reason }): Bound[] {
    const { reason } = wanted;
    const key = foldCase(wanted.name);
    const names = declaredNamesOf(owner);
    const found: Bound[] = [];
    const field = type.kind === 'Record' ? names.fields.get(key) : undefined;
    if (field) {
      const meant = bound({ is: 'field', table: owner, field }, reason, typeOf(field.type, field.options));
      found.push(this.isPartlyKnown(owner) ? { ...meant, mayDiffer: true } : meant);
    }
    const declared = type.kind === 'TestPage' ? undefined : names.functions.get(key);
    if (declared && (owner === this.scope.object || !declared.local)) {
      found.push(this.function(owner, declared, reason));
    }
    const column = names.columns.get(key);
    if (column) {
      const { name, at } = column;
      found.push(bound({ is: 'column', name, at, type: UNKNOWN, object: owner }, reason));
    }
    return found;
  }

  private missingMember(type: Type, owner: ObjectDeclaration | undefined, reason: Reason): Bound | undefined {
    const isRecord = type.kind === 'Record';
    if (!owner && OBJECT_KINDS[foldCase(type.kind)]) {
      return bound({ is: 'unknown', why: isRecord ? 'table' : 'object', missing: type }, reason);
    }
    if (owner && this.isPartlyKnown(owner)) {
      return bound({ is: 'unknown', why: 'text' }, reason);
    }
    // Members of .NET types and of test pages are not visible from here (RES-013).
    return isRecord || type.kind === 'Codeunit' ? undefined : bound({ is: 'unknown', why: 'type' }, reason);
  }

  behindDot(type: Type, name: string): Bound {
    switch (type.kind) {
      case 'CurrPage':
        return this.memberOfPage(name);
      case 'Part':
        if (foldCase(name) === 'page') {
          const page = type.id === undefined ? UNKNOWN : { kind: 'Page', id: type.id };
          return bound({ is: 'word' }, 'member', page);
        }
        return bound({ is: 'unknown', why: 'type' }, 'member');
      case '':
        return bound({ is: 'unknown', why: 'type' }, 'member', filterOfTestPage(name));
      case 'TestPage':
        if (foldCase(name) === 'filter') {
          return bound({ is: 'word' }, 'member', filterOfTestPage(name));
        }
        break;
    }
    return this.member(type, name, 'member') ?? bound({ is: 'no member', of: type.kind }, 'member');
  }

  private memberOfPage(name: string): Bound {
    const { controls, object } = this.scope;
    const control = controls?.get(foldCase(name));
    if (control) {
      const { name: declaredName, at, part } = control;
      const type = { kind: 'Part', id: part };
      return bound({ is: 'control', name: declaredName, at, type: UNKNOWN }, 'member', type);
    }
    const own = declaredNamesOf(object).functions.get(foldCase(name));
    const method = platformMethod('Page', name);
    const ofPlatform = method && bound({ is: 'platform function', function: method, owner: 'Page' }, 'member');
    const ofPage = own && this.function(object, own, 'member');
    // A `LOCAL` function cannot be reached from outside, and this is how the platform's is called then (RES-002).
    if (ofPage && ofPlatform) {
      return own.local ? { ...ofPlatform, hides: ofPage } : { ...ofPage, hides: ofPlatform };
    }
    return ofPage ?? ofPlatform ?? bound({ is: 'unknown', why: 'type' }, 'member');
  }

  /** A name that is nowhere. The object itself may have it where its text could not be read. */
  missing(): Bound {
    const { object, hasDamagedLocals } = this.scope;
    const mayExist = hasDamagedLocals || this.isPartlyKnown(object);
    return bound(mayExist ? { is: 'unknown', why: 'text' } : { is: 'no member', of: '' }, 'global');
  }

  /** The function in `SYSTEM.EVALUATE(…)` and `PAGE.RUN(…)`. */
  functionBehindWord(word: string, name: string): Bound {
    const called = isFunctionPrefix(word) ? platformFunction(name) : platformMethod(word, name, 'static');
    return called
      ? bound({ is: 'platform function', function: called, owner: word }, 'member', resultOf(called))
      : bound({ is: 'unknown', why: 'type' }, 'member');
  }
}

/** The filter of a test page, or of what may be a part of one, takes fields by name. */
const filterOfTestPage = (name: string): Type => (foldCase(name) === 'filter' ? { kind: 'TestPage Filter' } : UNKNOWN);
