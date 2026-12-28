import { SyntaxKind } from './kinds.ts';

/** LEX-010 */
const KIND_OF_WORD = {
  AND: SyntaxKind.And,
  ARRAY: SyntaxKind.Array,
  ASSERTERROR: SyntaxKind.AssertError,
  BEGIN: SyntaxKind.Begin,
  CASE: SyntaxKind.Case,
  DIV: SyntaxKind.Div,
  DO: SyntaxKind.Do,
  DOWNTO: SyntaxKind.DownTo,
  ELSE: SyntaxKind.Else,
  END: SyntaxKind.End,
  EVENT: SyntaxKind.Event,
  EXIT: SyntaxKind.Exit,
  FALSE: SyntaxKind.False,
  FOR: SyntaxKind.For,
  FOREACH: SyntaxKind.ForEach,
  IF: SyntaxKind.If,
  IN: SyntaxKind.In,
  LOCAL: SyntaxKind.Local,
  MOD: SyntaxKind.Mod,
  NOT: SyntaxKind.Not,
  OF: SyntaxKind.Of,
  OR: SyntaxKind.Or,
  PROCEDURE: SyntaxKind.Procedure,
  REPEAT: SyntaxKind.Repeat,
  TEMPORARY: SyntaxKind.Temporary,
  THEN: SyntaxKind.Then,
  TO: SyntaxKind.To,
  TRUE: SyntaxKind.True,
  UNTIL: SyntaxKind.Until,
  VAR: SyntaxKind.Var,
  WHILE: SyntaxKind.While,
  WITH: SyntaxKind.With,
  XOR: SyntaxKind.Xor,
} as const;
export const reservedWords = Object.keys(KIND_OF_WORD);
const SHORTEST = Math.min(...reservedWords.map((word) => word.length));
const LONGEST = Math.max(...reservedWords.map((word) => word.length));

interface ReservedWord {
  readonly spelling: string;
  readonly kind: number;
}

/** A small hash table over case-folded characters, so that no string is created for an identifier. */
const BUCKETS = 1024;
const buckets: ReservedWord[][] = Array.from({ length: BUCKETS }, () => []);

const LOWER_CASE_BIT = 0x20;
/**
 * Adds a character to the hash of a word, in either case. Starts with 0.
 * It runs for every letter, and the engine reads a constant from memory each time, so it holds the number of the bit.
 */
export const hashNext = (hash: number, code: number) => (hash * 31 + (code | 0x20)) | 0;
const hashOf = (word: string) => {
  let hash = 0;
  for (let i = 0; i < word.length; i++) {
    hash = hashNext(hash, word.charCodeAt(i));
  }
  return hash;
};
const bucketOf = (hash: number) => buckets[hash & (BUCKETS - 1)];

for (const [spelling, kind] of Object.entries(KIND_OF_WORD)) {
  bucketOf(hashOf(spelling)).push({ spelling, kind });
}

function isSpelled(text: string, start: number, spelling: string): boolean {
  for (let i = 0; i < spelling.length; i++) {
    if ((text.charCodeAt(start + i) & ~LOWER_CASE_BIT) !== spelling.charCodeAt(i)) {
      return false;
    }
  }
  return true;
}

/** The kind of the reserved word between these places, or `Ident`. `hash` was made with `hashNext`. */
export function wordKind(text: string, start: number, end: number, hash: number): number {
  const length = end - start;
  if (length < SHORTEST || length > LONGEST) {
    return SyntaxKind.Ident;
  }
  for (const { spelling, kind } of bucketOf(hash)) {
    if (spelling.length === length && isSpelled(text, start, spelling)) {
      return kind;
    }
  }
  return SyntaxKind.Ident;
}
