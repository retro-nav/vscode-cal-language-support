import { type Binding, unproven } from '../../meaning/binding/binder.ts';
import { textConstant } from '../../declarations/constant.ts';
import { type CalDocument, type Placed, childrenOf } from '../../document/document.ts';
import { SyntaxKind, isTrivia } from '../../syntax/kinds.ts';
import type { Meanings } from '../../meaning/meanings.ts';
import type { TextRange } from '../../text/text-range.ts';
import { endOf, solidChildrenOf } from '../../document/place-queries.ts';
import type { PlatformParameter } from '../../platform/platform.ts';
import { shownText } from '../../declarations/text-constants.ts';

/** Each kind has its own setting (Q-USE-1). */
export interface HintKinds {
  objectNames: boolean;
  textConstants: boolean;
  parameterNames: 'off' | 'literals' | 'all';
  optionNumbers: boolean;
  withRecords: boolean;
  temporaryRecords: boolean;
}
export interface Hint {
  at: number;
  text: string;
  of?: Binding;
  /** It stands before what it explains. */
  before?: true;
}

const LONGEST = 60;
const shortened = (text: string) => (text.length > LONGEST ? `${text.slice(0, LONGEST - 1)}…` : text);
const onOneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Record functions that change the database, unless the record is temporary. */
const CHANGES = new Set(['INSERT', 'MODIFY', 'MODIFYALL', 'DELETE', 'DELETEALL', 'RENAME']);

/** What the source leaves out, in this part of the text only, in the order of the text. */
export function hints(doc: CalDocument, meanings: Meanings, range: TextRange, kinds: HintKinds): Hint[] {
  const isAnyWanted = Object.values(kinds).some((kind) => kind !== false && kind !== 'off');
  return isAnyWanted ? new HintFinder(doc, meanings, range, kinds).find() : [];
}

class HintFinder {
  private readonly doc: CalDocument;
  private readonly meanings: Meanings;
  private readonly range: TextRange;
  private readonly kinds: HintKinds;
  private readonly found: Hint[] = [];
  private readonly names = new Map<number, Binding>();

  constructor(doc: CalDocument, meanings: Meanings, range: TextRange, kinds: HintKinds) {
    this.doc = doc;
    this.meanings = meanings;
    this.range = range;
    this.kinds = kinds;
  }

  find(): Hint[] {
    this.nameHints();
    if (this.kinds.parameterNames !== 'off') {
      this.parameterHints({ node: this.doc.root, start: 0 });
    }
    return this.found.sort((a, b) => a.at - b.at);
  }

  // ---- names

  private nameHints() {
    let doubtfulEnd = -1;
    for (const name of this.meanings.between(this.range.start, this.range.end)) {
      if (name.declares) {
        continue;
      }
      this.names.set(name.start, name);
      // What stands behind a doubtful name is as uncertain.
      const isMemberOfDoubtful = doubtfulEnd >= 0 && /^(?:\.|::)$/.test(this.doc.text.slice(doubtfulEnd, name.start));
      if (this.isDoubtful(name) || isMemberOfDoubtful) {
        doubtfulEnd = name.end;
        continue;
      }
      this.meaningHint(name);
      this.recordHints(name);
    }
  }
  /** A hint has no room to say that it may be wrong, so it says nothing where a hover would (RES-004, OQ-14). */
  private isDoubtful(name: Binding): boolean {
    return !!name.unsure || unproven(name, /^\s*\(/.test(this.doc.text.slice(name.end, name.end + 20)));
  }

  private meaningHint(name: Binding) {
    const text = this.explanation(name);
    if (text) {
      this.found.push({ at: name.end, text, of: name });
    }
  }
  private explanation(name: Binding): string | undefined {
    const { meaning } = name;
    switch (meaning.is) {
      case 'object':
        return this.kinds.objectNames ? this.objectName(name, meaning) : undefined;
      case 'variable':
        return this.kinds.textConstants ? this.constantText(meaning.variable.constant) : undefined;
      case 'option':
        return this.kinds.optionNumbers ? this.optionNumber(name, meaning) : undefined;
      default:
        return undefined;
    }
  }
  /** F-INL-1 */
  private objectName({ start, end }: Binding, { object, id }: MeaningOf<'object'>): string | undefined {
    const written = this.doc.text.slice(start, end);
    return object && written !== object.name && written.endsWith(String(id)) ? object.name : undefined;
  }
  /** F-INL-4 */
  private constantText(constant: Placed | undefined): string | undefined {
    const text = constant && shownText(textConstant(this.doc, constant))?.text;
    return text && shortened(text);
  }
  /** F-INL-3; the numbers of platform options are not in the catalog. */
  private optionNumber({ start }: Binding, { of, ordinal }: MeaningOf<'option'>): string | undefined {
    const { text } = this.doc;
    return of && text.slice(start - 2, start) === '::' && !/^\d/.test(text[start]) ? `${ordinal}` : undefined;
  }

  private recordHints({ meaning, end, through, temporary }: Binding) {
    if (this.kinds.withRecords && through && meaning.is !== 'unknown') {
      this.found.push({ at: end, text: shortened(onOneLine(through)) }); // F-INL-5
    }
    const changesRecord = meaning.is === 'platform function' && CHANGES.has(meaning.function.name);
    if (this.kinds.temporaryRecords && temporary && changesRecord) {
      this.found.push({ at: end, text: 'temporary' }); // F-INL-6
    }
  }

  // ---- parameters (F-INL-2)

  private parameterHints(place: Placed) {
    let called: Placed | undefined;
    for (const child of childrenOf(place)) {
      if (child.start > this.range.end) {
        return;
      }
      const reachesRange = endOf(child) >= this.range.start;
      if (
        reachesRange &&
        called &&
        child.node.kind === SyntaxKind.Arguments &&
        place.node.kind === SyntaxKind.Postfix
      ) {
        this.callHints(called, child);
      }
      if (!isTrivia(child.node.kind)) {
        called = calledName(child);
      }
      if (reachesRange && child.node.children) {
        this.parameterHints(child);
      }
    }
  }
  private callHints(name: Placed, list: Placed) {
    // A call over several lines may begin above the part that is asked for.
    const called = this.names.get(name.start) ?? this.meanings.at(name.start);
    if (!called || this.isDoubtful(called)) {
      return;
    }
    const parts = solidChildrenOf(list).filter(
      ({ node }) => node.kind !== SyntaxKind.LParen && node.kind !== SyntaxKind.RParen,
    );
    const count = parts.filter((part) => part.node.kind !== SyntaxKind.Comma).length;
    let index = 0;
    for (const part of parts) {
      if (part.node.kind === SyntaxKind.Comma) {
        index++;
      } else if (this.wantsParameterName(part)) {
        const parameter = parameterName(called, index, count);
        if (parameter && !this.saysAlready(part, parameter)) {
          this.found.push({ at: part.start, text: `${parameter}:`, before: true });
        }
      }
    }
  }
  private wantsParameterName(argument: Placed): boolean {
    const isInRange = argument.start >= this.range.start && argument.start <= this.range.end;
    return isInRange && argument.node.width > 0 && (this.kinds.parameterNames !== 'literals' || isLiteral(argument));
  }
  /** `Cust."Post Code"` for `PostCode`. */
  private saysAlready(argument: Placed, parameter: string): boolean {
    const name = lettersOf(parameter);
    return (
      (!!name && lettersOf(this.doc.slice(argument)).endsWith(name)) ||
      this.names.get(argument.start)?.meaning.is === 'object'
    );
  }
}

type MeaningOf<Is extends Binding['meaning']['is']> = Extract<Binding['meaning'], { is: Is }>;

const isIdentifier = ({ node }: Placed) => node.kind === SyntaxKind.Ident || node.kind === SyntaxKind.QuotedIdent;
function calledName(place: Placed): Placed | undefined {
  if (place.node.kind === SyntaxKind.Member) {
    return [...childrenOf(place)].findLast(isIdentifier);
  }
  return isIdentifier(place) ? place : undefined;
}

function parameterName({ meaning }: Binding, index: number, count: number): string | undefined {
  if (meaning.is === 'function') {
    return meaning.function.parameters[index]?.name;
  }
  if (meaning.is === 'platform function') {
    const signature = meaning.function.signatures.find(({ params }) => params.length >= count);
    return tellingName(signature?.params[index]);
  }
  return undefined;
}

const TYPES_WITHOUT_NAME = new Set<string | undefined>(['Any', 'Field', 'SameAsField']);
const NAMES_WITHOUT_MEANING = /^(?:String|Number|Value|Text|NewValue|FromValue|ToValue)\d*$/;
/** Names like `String` or `Value1` say nothing that is not seen anyway, and a field says its own name. */
function tellingName(parameter: PlatformParameter | undefined): string | undefined {
  if (!parameter || parameter.repeats || TYPES_WITHOUT_NAME.has(parameter.type)) {
    return undefined;
  }
  return NAMES_WITHOUT_MEANING.test(parameter.name) ? undefined : parameter.name;
}

function isLiteral(place: Placed): boolean {
  const { kind } = place.node;
  if (kind === SyntaxKind.Unary) {
    const parts = solidChildrenOf(place);
    return parts.length === 2 && isLiteral(parts[1]);
  }
  return (
    (kind >= SyntaxKind.Integer && kind <= SyntaxKind.String) || kind === SyntaxKind.True || kind === SyntaxKind.False
  );
}

const lettersOf = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
