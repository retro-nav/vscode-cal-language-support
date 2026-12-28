import { SyntaxKind } from './kinds.ts';

const KIND_OF_SIGN = {
  '(': SyntaxKind.LParen,
  ')': SyntaxKind.RParen,
  '*': SyntaxKind.Star,
  '+': SyntaxKind.Plus,
  ',': SyntaxKind.Comma,
  '-': SyntaxKind.Minus,
  '.': SyntaxKind.Dot,
  '/': SyntaxKind.Slash,
  ':': SyntaxKind.Colon,
  ';': SyntaxKind.Semicolon,
  '<': SyntaxKind.Less,
  '=': SyntaxKind.Eq,
  '>': SyntaxKind.Greater,
  '@': SyntaxKind.At,
  '[': SyntaxKind.LBracket,
  ']': SyntaxKind.RBracket,
  '}': SyntaxKind.RBrace,
} as const;
const KIND_OF_DOUBLE_SIGN = {
  '*=': SyntaxKind.StarAssign,
  '+=': SyntaxKind.PlusAssign,
  '-=': SyntaxKind.MinusAssign,
  '..': SyntaxKind.DotDot,
  '/=': SyntaxKind.SlashAssign,
  '::': SyntaxKind.ColonColon,
  ':=': SyntaxKind.Assign,
  '<=': SyntaxKind.LessEq,
  '<>': SyntaxKind.NotEq,
  '>=': SyntaxKind.GreaterEq,
} as const;

const ASCII = 128;
/** Kinds by character code, flat: the lexer asks for every sign of a file. */
const single = new Uint8Array(ASCII).fill(SyntaxKind.Unknown);
const double = new Uint8Array(ASCII * ASCII);
for (const [sign, kind] of Object.entries(KIND_OF_SIGN)) {
  single[sign.charCodeAt(0)] = kind;
}
for (const [sign, kind] of Object.entries(KIND_OF_DOUBLE_SIGN)) {
  double[sign.charCodeAt(0) * ASCII + sign.charCodeAt(1)] = kind;
}

/** The kind of a sign that stands alone; `Unknown` for a character that is no sign. */
export const signKind = (code: number): number => (code < ASCII ? single[code] : SyntaxKind.Unknown);
/** The kind of two characters that are one sign, or 0. */
export const doubleSignKind = (first: number, second: number): number =>
  first < ASCII && second < ASCII ? double[first * ASCII + second] : 0;
