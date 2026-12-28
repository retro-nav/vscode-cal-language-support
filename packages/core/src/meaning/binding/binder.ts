import { type Binding, type Bound, type Meaning, type Offer, type Scope, type Workspace, bound } from './binding.ts';
import {
  type Candidates,
  argumentCandidates,
  functionCandidates,
  memberCandidates,
  visibleCandidates,
  withoutOwner,
} from './candidate-names.ts';
import { chosenByArguments } from './call-forms.ts';
import { type Call, callOf, openedObjectType, takesFieldAt } from './platform-call.ts';
import { unquoted } from '../../declarations/names.ts';
import { type Placed, childrenOf } from '../../document/document.ts';
import { OBJECT_WORDS, isFunctionPrefix, isIntroducing } from './introducing-words.ts';
import { SyntaxKind, isTrivia } from '../../syntax/kinds.ts';
import { NameLookup } from './name-lookup.ts';
import { kindOfObject } from './object-lookup.ts';
import { endOf, isName } from '../../document/place-queries.ts';
import { foldCase, hasStatics, platformOption } from '../../platform/platform.ts';
import { type Type, UNKNOWN } from '../../platform/types.ts';

export * from './binding.ts';
export { hiddenBy, isFunction, unproven } from './call-forms.ts';
export { findObject, declaredNamesOf } from './object-lookup.ts';

/** `Rec.Lines[1].Amount`, as far as it has been read. */
interface Chain {
  type: Type;
  /** The name that says what the chain stands for: `Amount` in `Rec.Amount`. */
  last?: Binding;
  /** What a function at the end of the chain is called on. */
  receiver?: Type;
}

/** Where in a call an argument stands. */
interface ArgumentPlace {
  call: Call;
  takesField: boolean;
  typeBefore: Type;
}

/** What a function may take as a field: that of a record or of a query (EXP-033), or a member that cannot be seen. */
const CAN_BE_FIELD = new Set<Meaning['is']>(['field', 'column', 'unknown']);

const isAssignmentWithOperator = (kind: number) => kind >= SyntaxKind.PlusAssign && kind <= SyntaxKind.SlashAssign;
const holdsNames = (place: Placed) => place.node.children !== null || isName(place);

/** How many arguments follow a name: `F` and `F()` have none, and every comma adds one. */
function argumentsIn(place: Placed | undefined): number {
  if (place?.node.kind !== SyntaxKind.Arguments) {
    return 0;
  }
  const parts = [...childrenOf(place)].filter(({ node }) => !isTrivia(node.kind));
  const isEmpty = parts.every(({ node }) => node.kind === SyntaxKind.LParen || node.kind === SyntaxKind.RParen);
  return isEmpty ? 0 : parts.filter(({ node }) => node.kind === SyntaxKind.Comma).length + 1;
}

/** Gives every name in a piece of code its meaning. The text may be a whole object or a listing. */
export class Binder {
  readonly found: Binding[] = [];
  /** Where somebody is writing a name. The name itself may be anything. */
  wanted = -1;
  /** What could stand at the wanted place (F-CMP). */
  offer?: Offer;

  private readonly text: string;
  private readonly lookup: NameLookup;
  /** The name that says what was read last. */
  private last?: Binding;
  /** Where the target of the assignment that is being read ends. */
  private targetEnd = -1;
  /** A call that is still being written: any number of arguments may follow, so none decides which function is meant. */
  private readonly unfinished: number;

  constructor(workspace: Workspace, text: string, scope: Scope, unfinished = -1) {
    this.unfinished = unfinished;
    this.text = text;
    this.lookup = new NameLookup(workspace, scope);
  }

  /** Reads statements and expressions; gives the type of an expression. */
  code(place: Placed): Type {
    switch (place.node.kind) {
      case SyntaxKind.Ident:
      case SyntaxKind.QuotedIdent:
        return this.name(place).type;
      case SyntaxKind.Postfix:
        return this.postfix(place);
      case SyntaxKind.WithStatement:
        this.with(place);
        return UNKNOWN;
      case SyntaxKind.Parenthesized:
        return this.parts(place);
      default:
        this.parts(place);
        return UNKNOWN;
    }
  }

  private slice(place: Placed): string {
    return this.text.slice(place.start, endOf(place));
  }
  private put(place: Placed, meant: Bound): Binding {
    const binding: Binding = { ...meant, start: place.start, end: endOf(place) };
    this.found.push(binding);
    return binding;
  }

  // ---- statements

  /** Gives the type of the last part. */
  private parts(place: Placed): Type {
    const { kind } = place.node;
    let type: Type = UNKNOWN;
    let isTarget =
      kind === SyntaxKind.Assignment || kind === SyntaxKind.ForStatement || kind === SyntaxKind.ForEachStatement;
    let holdsOptionNumber = kind === SyntaxKind.Comparison || kind === SyntaxKind.Assignment;
    for (const part of childrenOf(place)) {
      if (isAssignmentWithOperator(part.node.kind)) {
        holdsOptionNumber = false; // an amount
      } else if (holdsNames(part)) {
        this.last = undefined;
        type = isTarget ? this.target(part) : this.code(part);
        isTarget = false;
      } else if (holdsOptionNumber && part.node.kind === SyntaxKind.Integer) {
        this.optionNumber(part, type);
      }
    }
    return type;
  }

  /** What gets a new value. */
  private target(place: Placed): Type {
    this.targetEnd = endOf(place);
    const type = this.code(place);
    if (this.last) {
      this.last.writes = true;
    }
    return type;
  }

  /** `Kind = 1`: the member behind the number (F-HOV-5). */
  private optionNumber(place: Placed, type: Type) {
    const ordinal = Number(this.slice(place));
    if (type.kind === 'Option' && type.options && ordinal < type.options.length) {
      const name = type.options[ordinal];
      this.put(place, bound({ is: 'option', name, ordinal, of: this.last?.meaning }, 'member', type));
    }
  }

  private with(place: Placed) {
    const { withs } = this.lookup;
    const outside = withs.length;
    for (const part of childrenOf(place)) {
      if (!holdsNames(part)) {
        continue;
      }
      const type = this.code(part);
      if (withs.length === outside) {
        withs.push({ type, written: this.slice(part) });
      }
    }
    withs.length = outside;
  }

  // ---- names

  private name(place: Placed, next?: Placed): Binding {
    this.offerAt(place, 'nothing', () => visibleCandidates(this.lookup), this.offeredAlone);
    const written = this.slice(place);
    const meant = this.lookup.alone(unquoted(written));
    if (meant) {
      this.last = this.put(place, this.called(meant, place, next));
      return this.last;
    }
    const isBreak = foldCase(written) === 'break'; // STM-040
    if (place.node.kind === SyntaxKind.Ident && (isBreak || isIntroducing(written))) {
      return this.put(place, bound({ is: 'word' }, 'platform'));
    }
    return this.put(place, this.lookup.missing());
  }

  /** The function that this call or assignment reaches (RES-002, EXP-026). */
  private called(meant: Bound, place: Placed, next: Placed | undefined): Bound {
    if (place.start === this.unfinished) {
      return meant;
    }
    const isAssigned = !next && endOf(place) === this.targetEnd;
    return chosenByArguments(meant, isAssigned ? 1 : argumentsIn(next));
  }

  private readonly offeredAlone = (name: string): Bound | undefined => {
    const meant = this.lookup.alone(name);
    if (meant && meant.meaning.is !== 'unknown') {
      return meant;
    }
    return isIntroducing(name) ? bound({ is: 'word' }, 'platform') : undefined;
  };

  private postfix(place: Placed): Type {
    const parts = [...childrenOf(place)].filter(({ node }) => !isTrivia(node.kind));
    const [first, second] = parts;
    const introduces = second !== undefined && this.introduces(first, second);
    const chain = introduces ? this.introducedChain(first, second) : this.startChain(first, second);
    for (let i = introduces ? 2 : 1; i < parts.length; i++) {
      this.extendChain(chain, parts[i], parts[i + 1]);
    }
    this.last = chain.last;
    return chain.type;
  }

  private startChain(first: Placed, next: Placed | undefined): Chain {
    if (!isName(first)) {
      return { type: this.code(first) };
    }
    const last = this.name(first, next);
    return { type: last.type, last, receiver: this.recordAround(last, unquoted(this.slice(first))) };
  }

  /** A function that is called without its record takes field names of the record it was found in. */
  private recordAround({ reason }: Binding, name: string): Type | undefined {
    const { withs, scope } = this.lookup;
    if (reason === 'with') {
      return withs.findLast(({ type }) => this.lookup.member(type, name, 'with') !== undefined)?.type;
    }
    return reason === 'implicit record' ? scope.implicit : undefined;
  }

  private extendChain(chain: Chain, part: Placed, next: Placed | undefined) {
    switch (part.node.kind) {
      case SyntaxKind.Member:
        chain.receiver = chain.type;
        for (const name of childrenOf(part)) {
          if (isName(name)) {
            chain.last = this.member(chain.type, name, next);
            chain.type = chain.last.type;
          }
        }
        break;
      case SyntaxKind.OptionAccess:
        this.option(chain, part);
        break;
      case SyntaxKind.Index:
        this.code(part);
        chain.type = chain.type.array ? { ...chain.type, array: false } : { kind: 'Char' };
        break;
      case SyntaxKind.Arguments:
        this.arguments(part, callOf(chain.last, chain.receiver, this.text));
        break;
      default:
        this.code(part);
    }
  }

  private member(type: Type, place: Placed, next: Placed | undefined): Binding {
    const find = (name: string) => this.lookup.behindDot(type, name);
    this.offerAt(place, 'dot', () => memberCandidates(this.lookup, type), find);
    return this.put(place, this.called(find(unquoted(this.slice(place))), place, next));
  }

  // ---- names behind a word

  /** `DATABASE::…`, `PAGE.RUN(…)`, `SYSTEM.EVALUATE(…)`, `TEXTENCODING::UTF8`: unless a variable of that name is meant (RES-022). */
  private introduces(first: Placed, next: Placed): boolean {
    if (first.node.kind !== SyntaxKind.Ident) {
      return false;
    }
    const word = this.slice(first);
    if (next.node.kind === SyntaxKind.OptionAccess) {
      const isType = OBJECT_WORDS[foldCase(word)] !== undefined || platformOption(word) !== undefined;
      return isType && this.lookup.alone(word)?.type.kind !== 'Option';
    }
    if (next.node.kind !== SyntaxKind.Member || !(hasStatics(word) || isFunctionPrefix(word))) {
      return false;
    }
    const known = this.lookup.alone(word);
    return !known || known.meaning.is === 'platform function';
  }

  /** The word and the one name behind it. What follows is read like any other member. */
  private introducedChain(first: Placed, second: Placed): Chain {
    const introducing = this.put(first, bound({ is: 'word' }, 'platform'));
    const name = [...childrenOf(second)].find(isName);
    if (!name) {
      this.code(second);
      return { type: UNKNOWN, last: introducing };
    }
    const word = this.slice(first);
    const last =
      second.node.kind === SyntaxKind.OptionAccess
        ? this.valueBehindWord(word, name)
        : this.functionBehindWord(word, name);
    return { type: last.type, last };
  }

  private valueBehindWord(word: string, place: Placed): Binding {
    const values = platformOption(word)?.values;
    const objectType = OBJECT_WORDS[foldCase(word)];
    if (!objectType) {
      return this.optionMember(values ?? [], place);
    }
    if (place.start === this.wanted) {
      this.offer = { after: 'colons', names: [], objects: objectType };
    }
    const name = unquoted(this.slice(place));
    const object = this.lookup.object({ kind: kindOfObject(objectType), object: name });
    const meaning: Meaning = { is: 'object', type: objectType, object, name, id: object?.id };
    return this.put(place, bound(meaning, 'member', { kind: 'Integer' }));
  }

  private functionBehindWord(word: string, place: Placed): Binding {
    const find = (name: string) => this.lookup.functionBehindWord(word, name);
    this.offerAt(place, 'dot', () => functionCandidates(word), find);
    return this.put(place, find(unquoted(this.slice(place))));
  }

  // ---- options

  private option({ type, last }: Chain, place: Placed) {
    const name = [...childrenOf(place)].find(isName);
    if (!name) {
      return;
    }
    if (type.options) {
      this.optionMember(type.options, name, last?.meaning);
    } else {
      this.put(name, bound({ is: 'unknown', why: 'type' }, 'member'));
    }
  }

  private optionMember(options: string[], place: Placed, of?: Meaning): Binding {
    const type: Type = { kind: 'Option', options };
    const memberAt = (ordinal: number) => bound({ is: 'option', name: options[ordinal], ordinal, of }, 'member', type);
    // Two members may have one name; the first one is meant.
    this.offerAt(
      place,
      'colons',
      () => withoutOwner(options),
      (name) => memberAt(options.indexOf(name)),
    );
    const written = foldCase(unquoted(this.slice(place)).trim());
    const ordinal = options.findIndex((option) => foldCase(option.trim()) === written);
    // A member that the list does not have may still compile (OQ-10).
    return this.put(place, ordinal < 0 ? bound({ is: 'unknown', why: 'type' }, 'member', type) : memberAt(ordinal));
  }

  // ---- arguments

  /** Where a platform function takes a field, its name belongs to the record before the dot (EXP-030). */
  private arguments(place: Placed, call: Call) {
    const openedType = openedObjectType(call.function);
    let index = 0;
    let type: Type = UNKNOWN;
    let typeBefore: Type = UNKNOWN;
    if (call.called) {
      call.called.arguments = argumentsIn(place);
    }
    for (const part of childrenOf(place)) {
      if (part.node.kind === SyntaxKind.Comma) {
        index++;
        typeBefore = type;
      } else if (openedType && index === 0 && part.node.kind === SyntaxKind.Integer && this.slice(part) !== '0') {
        this.objectNumber(part, openedType);
      } else if (isName(part)) {
        type = this.nameArgument(part, { call, takesField: takesFieldAt(call, index), typeBefore }) ?? type;
      } else if (part.node.children) {
        type = this.code(part);
      }
    }
  }

  /** Gives the type of the name, unless the function takes it as a field. */
  private nameArgument(place: Placed, { call, takesField, typeBefore }: ArgumentPlace): Type | undefined {
    if (takesField && (call.guess || call.receiver)) {
      this.fieldArgument(place, call);
      return undefined;
    }
    const type = this.code(place);
    this.doubtArgument(call, takesField ? typeBefore : undefined);
    return type;
  }

  /** `PAGE.RUN(21)`, `RecRef.OPEN(18)`: the object behind the number (RES-020). */
  private objectNumber(place: Placed, objectType: string) {
    const type: Type = { kind: kindOfObject(objectType), id: Number(this.slice(place)) };
    const object = this.lookup.object(type);
    const meaning: Meaning = { is: 'object', type: objectType, object, name: object?.name ?? '', id: type.id };
    this.put(place, bound(meaning, 'argument', type));
  }

  private fieldArgument(place: Placed, { guess, receiver }: Call) {
    if (guess || !receiver) {
      this.put(place, bound({ is: 'unknown', why: 'table' }, 'argument'));
      return;
    }
    const find = (name: string) => {
      const member = this.lookup.member(receiver, name, 'argument');
      return member && CAN_BE_FIELD.has(member.meaning.is) ? member : undefined;
    };
    this.offerAt(place, 'argument', () => argumentCandidates(this.lookup, receiver), find);
    const name = unquoted(this.slice(place));
    this.put(place, find(name) ?? bound({ is: 'no member', of: receiver.kind }, 'argument'));
  }

  /** A name that was read like any other, although the function may take a field by name there. `record` is the argument before it. */
  private doubtArgument({ called }: Call, record: Type | undefined) {
    const argument = this.found[this.found.length - 1];
    const { meaning } = argument;
    if (called?.meaning.is === 'unknown' && meaning.is === 'no member') {
      argument.meaning = called.meaning;
      return;
    }
    // `PAGE.RUN(0,Rec,Field)`: in every such call we know, the field is of that record and of the surrounding one (OQ-21).
    if (record && !(meaning.is === 'field' && meaning.table === this.lookup.object(record))) {
      argument.meaning = { is: 'unknown', why: 'rule' };
      argument.hides = undefined;
    }
  }

  // ---- what could stand here instead (F-CMP)

  private offerAt(
    place: Placed,
    after: Offer['after'],
    candidates: () => Candidates,
    find: (name: string) => Bound | undefined,
  ) {
    if (place.start !== this.wanted) {
      return;
    }
    const { names, unseen } = candidates();
    const seen = new Set<string>();
    const offered: Offer['names'] = [];
    for (const name of names) {
      const key = foldCase(name);
      if (!name || seen.has(key)) {
        continue;
      }
      seen.add(key);
      const meant = find(name);
      if (meant && meant.meaning.is !== 'unknown' && meant.meaning.is !== 'no member') {
        offered.push({ ...meant, name });
      }
    }
    this.offer = { after, names: offered, unseen };
  }
}
