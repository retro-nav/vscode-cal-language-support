import { K } from './kinds.ts';

const KIND_OF_SIGN = {
  '(': K.LParen,
  ')': K.RParen,
  '*': K.Star,
  '+': K.Plus,
  ',': K.Comma,
  '-': K.Minus,
  '.': K.Dot,
  '/': K.Slash,
  ':': K.Colon,
  ';': K.Semicolon,
  '<': K.Less,
  '=': K.Eq,
  '>': K.Greater,
  '@': K.At,
  '[': K.LBracket,
  ']': K.RBracket,
  '}': K.RBrace,
} as const;
const KIND_OF_DOUBLE_SIGN = {
  '*=': K.StarAssign,
  '+=': K.PlusAssign,
  '-=': K.MinusAssign,
  '..': K.DotDot,
  '/=': K.SlashAssign,
  '::': K.ColonColon,
  ':=': K.Assign,
  '<=': K.LessEq,
  '<>': K.NotEq,
  '>=': K.GreaterEq,
} as const;

const ASCII = 128;
/** Kinds by character code, flat: the lexer asks for every sign of a file. */
const single = new Uint8Array(ASCII).fill(K.Unknown);
const double = new Uint8Array(ASCII * ASCII);
for (const [sign, kind] of Object.entries(KIND_OF_SIGN)) {
  single[sign.charCodeAt(0)] = kind;
}
for (const [sign, kind] of Object.entries(KIND_OF_DOUBLE_SIGN)) {
  double[sign.charCodeAt(0) * ASCII + sign.charCodeAt(1)] = kind;
}

/** The kind of a sign that stands alone; `Unknown` for a character that is no sign. */
export const signKind = (code: number): number => (code < ASCII ? single[code] : K.Unknown);
/** The kind of two characters that are one sign, or 0. */
export const doubleSignKind = (first: number, second: number): number =>
  first < ASCII && second < ASCII ? double[first * ASCII + second] : 0;
