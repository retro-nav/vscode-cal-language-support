import { SyntaxKind } from '../../syntax/kinds.ts';
import { Lexer } from '../../syntax/lexer.ts';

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
  SyntaxKind.Semicolon,
  SyntaxKind.Begin,
  SyntaxKind.End,
  SyntaxKind.Then,
  SyntaxKind.Else,
  SyntaxKind.Do,
  SyntaxKind.Repeat,
  SyntaxKind.Until,
  SyntaxKind.If,
  SyntaxKind.While,
  SyntaxKind.For,
  SyntaxKind.ForEach,
  SyntaxKind.With,
  SyntaxKind.Case,
  SyntaxKind.Of,
  SyntaxKind.To,
  SyntaxKind.DownTo,
  SyntaxKind.Exit,
  SyntaxKind.Assign,
]);

/** The innermost call that is still open at the end of the text. */
export function openCall(text: string): OpenCall | undefined {
  const lexer = new Lexer(text);
  const open: OpenBracket[] = [];
  let before: Token | undefined;
  for (lexer.start(); lexer.kind !== SyntaxKind.EOF; lexer.scan()) {
    const token = { kind: lexer.kind, start: lexer.tokenStart, end: lexer.tokenEnd };
    addToken(open, token);
    if (token.kind === SyntaxKind.LParen || token.kind === SyntaxKind.LBracket) {
      const isCall =
        token.kind === SyntaxKind.LParen &&
        (before?.kind === SyntaxKind.Ident || before?.kind === SyntaxKind.QuotedIdent);
      open.push({ name: isCall ? before : undefined, commas: 0, firstArgument: [] });
    }
    before = token;
  }
  // `F((a + b`: brackets that only group belong to the call around them.
  return open.findLast((bracket): bracket is OpenCall => !!bracket.name);
}

function addToken(open: OpenBracket[], token: Token) {
  const innermost = open.at(-1);
  if (token.kind === SyntaxKind.RParen || token.kind === SyntaxKind.RBracket) {
    open.pop();
  } else if (BRACKET_ENDS.has(token.kind)) {
    open.length = 0;
  } else if (innermost && token.kind === SyntaxKind.Comma) {
    innermost.commas++;
  } else if (innermost && !innermost.commas) {
    innermost.firstArgument.push(token);
  }
}
