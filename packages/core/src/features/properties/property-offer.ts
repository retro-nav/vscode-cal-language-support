import type { Workspace } from '../../meaning/binding/binder.ts';
import type { ObjectDeclaration } from '../../declarations/declarations.ts';
import type { CalDocument } from '../../document/document.ts';
import { OptionMemberFinder } from './option-member.ts';
import type { TextRange } from '../../text/text-range.ts';
import { foldCase } from '../../platform/platform.ts';
import { valuesOf } from '../../platform/property-catalog.ts';
import { type ValueKind, valueKind } from '../../parser/property-kinds.ts';
import type { PropertyValueAt } from './property-position.ts';
import { wordsAfter } from './property-words.ts';
import { matchLength } from '../../text/text-match.ts';
import { type ReadOffer, ValueReader } from './value-reader.ts';
import { type ConstantWord, depthOf, isInside } from './value-text.ts';
import { namesField } from '../../meaning/binding/values.ts';

/** What could stand at the cursor inside a value, and the part of the text that it replaces. */
export interface ValueOffer {
  start: number;
  end: number;
  typed: string;
  values: string[];
  /** Words such as `CONST` and `WHERE`; they replace letters only, not the name that may also begin further left. */
  words: string[];
  wordStart: number;
  wordEnd: number;
  fields?: ObjectDeclaration;
  records?: string[];
  /** Objects of these types, written in this way. */
  objects?: { types: string[]; as: 'joined' | 'spaced' | 'number' | 'name' | 'permission' };
  unseen?: true;
}

const RUNNABLE = ['Page', 'Report', 'Codeunit', 'XMLport', 'Query'];
/** Values in which names can stand. */
const KINDS_WITH_NAMES = new Set<ValueKind>([
  'fields',
  'formula',
  'relation',
  'view',
  'filters',
  'link',
  'sourceField',
  'element',
]);
/** Behind these a name can begin, and it may also hold most of them itself (PRP-002, PRP-006). */
const NAME_LIMITS = /[=,(.):]|\b(?:ELSE|WHERE)\s/g;
/** So many places are tried, from the cursor back. */
const MOST_TRIES = 8;
const LONGEST_REST = 200;
const REST_OF_VALUE = /^[^;}\]\r\n]*?(?=[ \t]*(?:[;}\]\r\n]|$))/;
const OPEN_CONDITION = /\bIF\s*\((?:[^()]|\([^()]*\))*$/i;

/** The value around the cursor. */
interface WrittenValue {
  kind: ValueKind;
  property: string;
  element: string;
  offset: number;
  /** Where the value begins, behind blanks and its bracket. */
  start: number;
  /** From there to the cursor. */
  before: string;
  /** Behind the cursor, as far as it can matter. */
  rest: string;
}

export function valueOffer(
  doc: CalDocument,
  offset: number,
  at: PropertyValueAt,
  { workspace, declared }: { workspace: Workspace; declared: ObjectDeclaration },
): ValueOffer | undefined {
  const value = writtenValue(doc, offset, at);
  const { kind, property, element, before } = value;
  if (kind === 'object') {
    return objectOffer(value);
  }
  if (kind === 'permissions') {
    return permissionOffer(value);
  }
  // On controls it may be any expression, and those are the business of `completion`.
  if (kind === 'expression' && element.startsWith('page/')) {
    return undefined;
  }
  const values = valuesOf(property, element);
  if (values.length) {
    return /[\r\n(]/.test(before) ? undefined : { ...wholeValue(value), values };
  }
  if (!KINDS_WITH_NAMES.has(kind) && !namesField(property)) {
    return undefined;
  }
  return nameOffer(value, () => new ValueReader(doc, at, workspace, declared));
}

function writtenValue(doc: CalDocument, offset: number, at: PropertyValueAt): WrittenValue {
  const { property, element } = at;
  const start = at.start + matchLength(/^[ \t]*\[?/, doc.text.slice(at.start, offset));
  return {
    kind: valueKind(property),
    property,
    element,
    offset,
    start,
    before: doc.text.slice(start, offset),
    rest: doc.text.slice(offset, offset + LONGEST_REST),
  };
}

const wholeValue = ({ offset, start, before, rest }: WrittenValue): ValueOffer => ({
  start,
  end: offset + matchLength(REST_OF_VALUE, rest),
  typed: before,
  values: [],
  words: [],
  wordStart: offset,
  wordEnd: offset,
});

// ---- objects

function objectOffer(value: WrittenValue): ValueOffer | undefined {
  return /[\r\n]/.test(value.before) ? undefined : { ...wholeValue(value), objects: objectsOf(value.property) };
}
function objectsOf(property: string): ValueOffer['objects'] {
  switch (foldCase(property)) {
    case 'runobject':
      return { types: RUNNABLE, as: 'spaced' };
    case 'tableno':
      return { types: ['Table'], as: 'number' };
    default:
      return { types: [/page|form/i.test(property) ? 'Page' : 'Table'], as: 'joined' };
  }
}

/** `TableData 18=rm`, one after the other. */
function permissionOffer(value: WrittenValue): ValueOffer | undefined {
  const typed = /(?:^|,)\s*([^,=]*)$/.exec(value.before)?.[1];
  if (typed === undefined) {
    return undefined;
  }
  return {
    ...wholeValue(value),
    start: value.offset - typed.length,
    end: value.offset + matchLength(/^[^,;=}\r\n]*/, value.rest),
    typed,
    objects: { types: ['Table'], as: 'permission' },
  };
}

// ---- names

function nameOffer(value: WrittenValue, createReader: () => ValueReader): ValueOffer | undefined {
  const { kind, element, before } = value;
  const word = wordOffer(value);
  if (kind === 'view' && /\bORDER\s*\($/i.test(before.slice(0, before.length - word.typed.length))) {
    return { ...word, values: ['Ascending', 'Descending'] };
  }
  // Right of `=` stands one of these words, never a bare name (PRP-010); only queries name a data item there.
  if (word.words[0] === 'FIELD' && !element.startsWith('query/')) {
    return word;
  }
  const reader = createReader();
  for (const nameStart of nameStarts(before)) {
    if (canBeginAt(value, nameStart)) {
      const offer = offerFrom(value, nameStart, reader);
      if (offer) {
        return { ...word, ...offer };
      }
    }
  }
  return word.words.length ? word : undefined;
}

/** The words of the language that fit here, in place of the letters at the cursor. */
function wordOffer({ kind, offset, before, rest }: WrittenValue): ValueOffer {
  const lettersLength = matchLength(/[A-Za-z]*$/, before);
  const start = offset - lettersLength;
  const end = offset + matchLength(/^[A-Za-z]*/, rest);
  return {
    start,
    end,
    typed: before.slice(before.length - lettersLength),
    values: [],
    words: wordsAfter(kind, before.slice(0, before.length - lettersLength)),
    wordStart: start,
    wordEnd: end,
  };
}

/** Where the name at the cursor could begin, the nearest first. */
function nameStarts(before: string): Set<number> {
  const starts = [0, ...[...before.matchAll(NAME_LIMITS)].map((limit) => limit.index + limit[0].length)]
    .map((start) => start + matchLength(/^[\s"]*/, before.slice(start)))
    .reverse()
    .slice(0, MOST_TRIES);
  return new Set(starts);
}

const CONSTANT_WORDS: ConstantWord[] = ['FILTER', 'CONST'];
function canBeginAt({ element, before }: WrittenValue, nameStart: number): boolean {
  const head = before.slice(0, nameStart);
  // In an open filter stand its members, and no name that begins further left goes on in it.
  const constant = CONSTANT_WORDS.find((word) => isInside(before, word));
  if (constant && !isInside(head, constant)) {
    return false;
  }
  // Right of `=` a name stands in queries only (PRP-010).
  if (!element.startsWith('query/') && /=[\s"]*$/.test(head) && !isInside(head, 'FILTER')) {
    return false;
  }
  const typed = before.slice(nameStart);
  const isFinished = depthOf(typed) < 0 || /[\r\n]/.test(typed);
  return !isFinished;
}

/** The parser says whether a name begins at this place of the value. */
function offerFrom(value: WrittenValue, nameStart: number, reader: ValueReader): Partial<ValueOffer> | undefined {
  const isQuoted = value.before[nameStart - 1] === '"';
  const begin = isQuoted ? nameStart - 1 : nameStart;
  const head = value.before.slice(0, begin);
  for (const ending of endingsFor(value.kind, head)) {
    const offer = reader.offerBetween(head, ending);
    if (offer) {
      const range = offer.options
        ? memberRange(value, value.start + begin, offer.options, reader)
        : { start: value.start + begin, end: reader.nameEnd(value.start + begin, value.offset) };
      const typed = value.before.slice(range.start - value.start + (isQuoted ? 1 : 0));
      return { ...range, typed, ...offeredNames(offer) };
    }
  }
  return undefined;
}

const offeredNames = ({ options, fields, unseen, records, objects }: ReadOffer): Partial<ValueOffer> => ({
  values: options ?? [],
  fields,
  unseen,
  records,
  objects: objects ? { types: [objects], as: 'name' } : undefined,
});

/** What may still be missing behind a name, so that the parser can read the value. */
function endingsFor(kind: ValueKind, head: string): string[] {
  const depth = depthOf(head);
  const close = ')'.repeat(Math.max(0, depth));
  const endings = [close, `=CONST(1)${close}`, `=CONST(1)${close} x`];
  // Without its comparison and a table behind it, a condition reads as a table itself.
  if (kind === 'relation' && depth === 1 && OPEN_CONDITION.test(head)) {
    return [`=CONST(1)${close} x`, ...endings];
  }
  return kind === 'sourceField' && !head.includes('::') ? ['::x', ...endings] : endings;
}

/** A member may hold the signs at which names are looked for, so it is searched for in the whole text of the constant. */
function memberRange(value: WrittenValue, nameStart: number, options: string[], reader: ValueReader): TextRange {
  const { start, offset, before } = value;
  const first = reader.textStart(nameStart);
  const end = Math.max(reader.nameEnd(nameStart, offset), reader.nameEnd(first, offset));
  const text = reader.sourceBetween(first, end);
  const finder = new OptionMemberFinder(text, offset - first, options);
  const member = isInside(before.slice(0, first - start), 'FILTER') ? finder.inFilter() : finder.inConstant();
  return { start: first + member.start, end: first + member.end };
}
