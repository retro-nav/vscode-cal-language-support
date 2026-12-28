import { LEFT_BRACE, RIGHT_BRACE, endsLine, startsLine } from '../text/chars.ts';
import { isTriggerSpelling, valueKind } from './property-kinds.ts';

const OBJECT_START = /OBJECT[ \t]+\[?[ \t]*[A-Za-z]+[ \t]+\d/iy;
const SECTION_START = /[ \t]*([A-Z][A-Z-]+)[ \t]*(?:\r\n|\n|\r)\s*\{/y;
const PROPERTY_START = /([A-Za-z][A-Za-z0-9 /&.:_-]*)=/y;
/** An entry begins with its number, a GUID, an empty column, or the type of a menu node (FMT-043). */
const ENTRY_START = /\{[ \t]*(?:[\d[;]|[A-Za-z]+[ \t]*;)/y;
const LANGUAGE_START = /\s*(?:[A-Z]{3}|@@@)=/y;

/** The match of a sticky expression at exactly this place, or the next match of a global one. */
export const matchAt = (expression: RegExp, text: string, at: number) => {
  expression.lastIndex = at;
  return expression.exec(text);
};
/** Where a global expression for one character matches next, or the end of the text. */
export function findNext(expression: RegExp, text: string, from: number): number {
  expression.lastIndex = from;
  return expression.test(text) ? expression.lastIndex - 1 : text.length;
}

export const startsObject = (text: string, at: number) => matchAt(OBJECT_START, text, at) !== null;

/** Does `ENU=` or the like stand here, after any space? */
export const startsLanguage = (text: string, at: number) => matchAt(LANGUAGE_START, text, at) !== null;

/** The name of the section that begins here. */
export const sectionNameAt = (text: string, at: number): string | undefined => matchAt(SECTION_START, text, at)?.[1];

/** The name of the property that begins here. */
export const propertyNameAt = (text: string, at: number): string | undefined => matchAt(PROPERTY_START, text, at)?.[1];

export const startsEntry = (text: string, at: number) =>
  text.charCodeAt(at) === LEFT_BRACE && matchAt(ENTRY_START, text, at) !== null;

/** `}` with nothing after it on the line closes an entry. Others belong to a GUID or a text (FMT-043). */
export const closesEntry = (text: string, at: number) => text.charCodeAt(at) === RIGHT_BRACE && endsLine(text, at + 1);

/** `}` with nothing else on its line. */
export const isBraceAlone = (text: string, at: number) => closesEntry(text, at) && startsLine(text, at);

/** Does this name, found at the beginning of a line, surely begin another property and not go on with a value? */
export const isKnownProperty = (name: string) =>
  !name.includes(' ') && (isTriggerSpelling(name) || valueKind(name) !== 'plain');
