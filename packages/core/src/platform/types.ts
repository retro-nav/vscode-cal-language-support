import { literalValue } from '../syntax/text-literal.ts';
import { unquoted } from '../declarations/names.ts';
import { foldCase } from '../text/fold-case.ts';
import { wordTable } from './word-table.ts';

/** A type as far as names depend on it. `kind` is written as in the catalog: `Record`, `Codeunit`, `Text` … */
export interface Type {
  kind: string;
  /** The table or object, by number; a listing has the name instead. */
  id?: number;
  object?: string;
  options?: string[];
  /** How many characters a `Text` or `Code` has room for; undefined when it has no limit, or nobody knows it. */
  length?: number;
  array?: boolean;
  /** Of an array with several. */
  dimensions?: number;
  temporary?: boolean;
}
export const UNKNOWN: Type = { kind: '' };

const HOLDS_CHARACTERS = /^(?:text|code)$/i;

/** What so many indexes reach: `A[1,2]` is `A[1][2]` (TYP-020), and in a text it is a `Char` (TYP-021). */
export function elementOf({ dimensions = 1, ...type }: Type, indexes: number): Type {
  if (!type.array) {
    return HOLDS_CHARACTERS.test(type.kind) && indexes === 1 ? { kind: 'Char' } : UNKNOWN;
  }
  const left = dimensions - indexes;
  if (left < 0) {
    return UNKNOWN;
  }
  return left > 0 ? { ...type, ...(left > 1 && { dimensions: left }) } : { ...type, array: false };
}

/** Types that name an object. Numbers behind other types are lengths (OBJ-082). */
export const OBJECT_KINDS = wordTable({
  record: 'Table',
  codeunit: 'Codeunit',
  page: 'Page',
  testpage: 'Page',
  report: 'Report',
  testrequestpage: 'Report',
  query: 'Query',
  xmlport: 'XMLport',
});
const CATALOG_SPELLING = wordTable({
  record: 'Record',
  codeunit: 'Codeunit',
  page: 'Page',
  testpage: 'TestPage',
  report: 'Report',
  testrequestpage: 'TestRequestPage',
  query: 'Query',
  xmlport: 'XMLport',
  recordref: 'RecordRef',
  fieldref: 'FieldRef',
  keyref: 'KeyRef',
  recordid: 'RecordID',
  bigtext: 'BigText',
  instream: 'InStream',
  outstream: 'OutStream',
  dotnet: 'DotNet',
  blob: 'BLOB',
});

const ARRAY = /^ARRAY\s*\[(?<sizes>[^\]]*)\]\s*OF\s+/i;

/** `[2, 3]` for `ARRAY [2,3] OF Text`; none when it is no array (TYP-014). */
export const sizesOfArray = (written: string): number[] =>
  ARRAY.exec(written)?.groups?.sizes.split(',').map(Number) ?? [];

const MOST_TYPES = 50_000;
const typesAsWritten = new Map<string, Type>();

/** Reads a type as it is written in a declaration (TYP-010 to TYP-020) or in the column of a field (TYP-011). */
export function typeOf(written: string, options = ''): Type {
  const key = options ? `${written}\n${options}` : written;
  const known = typesAsWritten.get(key);
  if (known) {
    return known;
  }
  if (typesAsWritten.size > MOST_TYPES) {
    typesAsWritten.clear(); // half-typed types would stay for ever
  }
  const type = readType(written, options);
  typesAsWritten.set(key, type);
  return type;
}

function readType(written: string, options: string): Type {
  let rest = written.trim();
  const type: Type = { kind: '' };
  const array = ARRAY.exec(rest);
  if (array) {
    type.array = true;
    const dimensions = sizesOfArray(rest).length;
    if (dimensions > 1) {
      type.dimensions = dimensions;
    }
    rest = rest.slice(array[0].length);
  }
  const temporary = /^TEMPORARY\s+/i.exec(rest);
  if (temporary) {
    type.temporary = true;
    rest = rest.slice(temporary[0].length);
  }
  if (rest.startsWith("'")) {
    type.kind = 'Option';
    type.options = optionMembers(literalValue(rest));
    return type;
  }
  const word = /^[A-Za-z]+/.exec(rest)?.[0] ?? '';
  type.kind = CATALOG_SPELLING[foldCase(word)] ?? word;
  if (type.kind === 'Option' && options) {
    type.options = optionMembers(options); // without a list nothing is known of its members
  }
  const length = HOLDS_CHARACTERS.test(word) && /^\s*\[?\s*(\d+)/.exec(rest.slice(word.length));
  if (length) {
    type.length = Number(length[1]);
  }
  if (OBJECT_KINDS[foldCase(word)]) {
    readObjectReference(rest.slice(word.length).trim(), type);
  }
  return type;
}

function readObjectReference(reference: string, type: Type) {
  const number = /^\d+/.exec(reference);
  if (number) {
    type.id = Number(number[0]);
  } else if (reference) {
    type.object = unquoted(reference);
  }
}

const QUOTE = 0x22;
const COMMA = 0x2c;

/** Every comma counts, and blanks are names (PRP-054). */
export function optionMembers(list: string): string[] {
  const found: string[] = [];
  let end = list.length;
  let isQuoted = false;
  const addFrom = (start: number) => {
    const member = list.slice(start, end);
    found.push(unquoted(member.trim()) || member);
  };
  // From the end, so that a quote without a partner spoils only what stands before it.
  for (let i = list.length - 1; i >= 0; i--) {
    const character = list.charCodeAt(i);
    if (character === QUOTE) {
      isQuoted = !isQuoted;
    } else if (character === COMMA && !isQuoted) {
      addFrom(i + 1);
      end = i;
    }
  }
  addFrom(0);
  return found.reverse();
}
