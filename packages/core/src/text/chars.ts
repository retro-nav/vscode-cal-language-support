export const TAB = 0x09;
export const LINE_FEED = 0x0a;
export const CARRIAGE_RETURN = 0x0d;
export const SPACE = 0x20;
export const DOUBLE_QUOTE = 0x22;
export const SINGLE_QUOTE = 0x27;
export const LEFT_PARENTHESIS = 0x28;
export const RIGHT_PARENTHESIS = 0x29;
export const COMMA = 0x2c;
export const DOT = 0x2e;
export const SLASH = 0x2f;
export const DIGIT_ZERO = 0x30;
export const SEMICOLON = 0x3b;
export const EQUALS = 0x3d;
export const LEFT_BRACKET = 0x5b;
export const RIGHT_BRACKET = 0x5d;
export const LEFT_BRACE = 0x7b;
export const RIGHT_BRACE = 0x7d;

// These run for every character of 300 MB. The engine reads an exported constant from memory each time, so they hold the numbers.
/** LEX-033: no other "digits". */
export const isDigit = (code: number) => code >= 0x30 && code <= 0x39;
/** CR and LF. FMT-005: nothing else ends a line. */
export const isEol = (code: number) => code === 0x0a || code === 0x0d;
/** Space, tab, no-break space, byte order mark, and control characters that end no line. */
export const isBlank = (code: number) =>
  code === 0x20 || code === 0x09 || code === 0xa0 || code === 0xfeff || (code < 0x20 && code !== 0x0a && code !== 0x0d);
export const isSpace = (code: number) => isBlank(code) || isEol(code);
/** a–z, A–Z, `_`, and letters outside them, which are accepted without quotes (LEX-005). */
export const isNameStart = (code: number) =>
  (code >= 0x61 && code <= 0x7a) ||
  (code >= 0x41 && code <= 0x5a) ||
  code === 0x5f ||
  (code >= 0x80 && code !== 0xa0 && code !== 0xfeff);
export const isNamePart = (code: number) => isNameStart(code) || isDigit(code);

/** The first place from `from` on that holds no space. */
export function skipSpace(text: string, from: number, limit = text.length): number {
  let at = from;
  while (at < limit && isSpace(text.charCodeAt(at))) {
    at++;
  }
  return at;
}
/** The same, but on one line. */
export function skipBlanks(text: string, from: number): number {
  let at = from;
  while (at < text.length && isBlank(text.charCodeAt(at))) {
    at++;
  }
  return at;
}
/** Where the text between `from` and `end` ends when the space behind it is left out. */
export function trimEnd(text: string, from: number, end: number): number {
  let at = end;
  while (at > from && isSpace(text.charCodeAt(at - 1))) {
    at--;
  }
  return at;
}
export function lineStart(text: string, from: number): number {
  let at = from;
  while (at > 0 && !isEol(text.charCodeAt(at - 1))) {
    at--;
  }
  return at;
}
export function lineEnd(text: string, from: number): number {
  let at = from;
  while (at < text.length && !isEol(text.charCodeAt(at))) {
    at++;
  }
  return at;
}
/** Do only blanks stand before this place on its line? */
export function startsLine(text: string, from: number): boolean {
  let at = from - 1;
  while (at >= 0 && isBlank(text.charCodeAt(at))) {
    at--;
  }
  return at < 0 || isEol(text.charCodeAt(at));
}
/** Do only blanks stand from this place to the end of its line? */
export function endsLine(text: string, from: number): boolean {
  const at = skipBlanks(text, from);
  return at >= text.length || isEol(text.charCodeAt(at));
}
