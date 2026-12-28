import { K } from './kinds.ts';
import { Lexer } from './lexer.ts';

export interface Token {
  kind: number;
  start: number;
  end: number;
}
/** A bracket that is still open at the end of the text. */
interface OpenBracket {
  /** The name before the bracket. */
  name?: Token;
  commas: number;
  firstArgument: Token[];
}
export type OpenCall = OpenBracket & { name: Token };

/** Words that cannot stand inside brackets: what was open before them was never closed. */
const BRACKET_ENDS = new Set<number>([
  K.Semicolon,
  K.Begin,
  K.End,
  K.Then,
  K.Else,
  K.Do,
  K.Repeat,
  K.Until,
  K.If,
  K.While,
  K.For,
  K.ForEach,
  K.With,
  K.Case,
  K.Of,
  K.To,
  K.DownTo,
  K.Exit,
  K.Assign,
]);

/** The innermost call that is still open at the end of the text. */
export function openCall(text: string): OpenCall | undefined {
  const lexer = new Lexer(text);
  const open: OpenBracket[] = [];
  let before: Token | undefined;
  for (lexer.start(); lexer.t !== K.EOF; lexer.scan()) {
    const token = { kind: lexer.t, start: lexer.ts, end: lexer.te };
    addToken(open, token);
    if (token.kind === K.LParen || token.kind === K.LBracket) {
      const isCall = token.kind === K.LParen && (before?.kind === K.Ident || before?.kind === K.QuotedIdent);
      open.push({ name: isCall ? before : undefined, commas: 0, firstArgument: [] });
    }
    before = token;
  }
  // `F((a + b`: brackets that only group belong to the call around them.
  return open.findLast((bracket): bracket is OpenCall => !!bracket.name);
}

function addToken(open: OpenBracket[], token: Token) {
  const innermost = open.at(-1);
  if (token.kind === K.RParen || token.kind === K.RBracket) {
    open.pop();
  } else if (BRACKET_ENDS.has(token.kind)) {
    open.length = 0;
  } else if (innermost && token.kind === K.Comma) {
    innermost.commas++;
  } else if (innermost && !innermost.commas) {
    innermost.firstArgument.push(token);
  }
}
