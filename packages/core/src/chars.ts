export const isDigit = (c: number) => c >= 48 && c <= 57; // LEX-033: no other "digits"
export const isEol = (c: number) => c === 10 || c === 13; // FMT-005: nothing else ends a line
export const isBlank = (c: number) =>
  c === 32 || c === 9 || c === 0xa0 || c === 0xfeff || (c < 32 && c !== 10 && c !== 13);
export const isSpace = (c: number) => isBlank(c) || isEol(c);
/** Letters outside a–z are accepted without quotes (LEX-005). */
export const isNameStart = (c: number) =>
  (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || c === 95 || (c >= 0x80 && c !== 0xa0 && c !== 0xfeff);
export const isNamePart = (c: number) => isNameStart(c) || isDigit(c);
