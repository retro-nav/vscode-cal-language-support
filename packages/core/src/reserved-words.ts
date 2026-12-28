import { K } from './kinds.ts';

/** LEX-010 */
const KIND_OF_WORD = {
  AND: K.And,
  ARRAY: K.Array,
  ASSERTERROR: K.AssertError,
  BEGIN: K.Begin,
  CASE: K.Case,
  DIV: K.Div,
  DO: K.Do,
  DOWNTO: K.DownTo,
  ELSE: K.Else,
  END: K.End,
  EVENT: K.Event,
  EXIT: K.Exit,
  FALSE: K.False,
  FOR: K.For,
  FOREACH: K.ForEach,
  IF: K.If,
  IN: K.In,
  LOCAL: K.Local,
  MOD: K.Mod,
  NOT: K.Not,
  OF: K.Of,
  OR: K.Or,
  PROCEDURE: K.Procedure,
  REPEAT: K.Repeat,
  TEMPORARY: K.Temporary,
  THEN: K.Then,
  TO: K.To,
  TRUE: K.True,
  UNTIL: K.Until,
  VAR: K.Var,
  WHILE: K.While,
  WITH: K.With,
  XOR: K.Xor,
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
    return K.Ident;
  }
  for (const { spelling, kind } of bucketOf(hash)) {
    if (spelling.length === length && isSpelled(text, start, spelling)) {
      return kind;
    }
  }
  return K.Ident;
}
