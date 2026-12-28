import { EQUALS, LEFT_BRACE, RIGHT_BRACE, skipSpace } from '../text/chars.ts';
import type { ProblemCode } from '../syntax/green.ts';
import { SyntaxKind, isReservedWord } from '../syntax/kinds.ts';
import { Lexer } from '../syntax/lexer.ts';

const MAX_DEPTH = 400;
const ATTRIBUTE = /\[\s*[A-Za-z]+\s*(?:\([^\r\n]*\))?\s*\]\s*(?:\[|LOCAL\b|PROCEDURE\b|\/\/|\{)/iy;
const SECTION_AHEAD = /(?:OBJECT |[A-Z][A-Z-]{2,}[ \t]*[\r\n]+[ \t]*\{)/y;
/** Names that are surely a property and not a variable, when `=` stands behind them at the beginning of a line. */
const NEXT_PROPERTY = /^(?:On[A-Z]|[A-Z][A-Za-z]+(?:ML|Expr|ID|Type|Link|View|Class|Formula|Relation|List|Table)$)/;

/** What all grammars of code share: expecting a token, reporting once, and finding the place where reading can go on. */
export class RecoveringParser extends Lexer {
  private depth = 0;

  /** One mistake gives one error: nothing more is reported until something was read. */
  protected report(code: ProblemCode, at: number, width: number, detail?: string) {
    if (this.lastProblem === this.tokenStart) {
      return;
    }
    this.lastProblem = this.tokenStart;
    if (this.behindUnclosedComment) {
      this.flush(); // the comment belongs to what it broke, so that both are read again together
      return;
    }
    this.problem(code, at, width, detail);
  }
  protected reportUnexpected() {
    this.report('unexpected', this.tokenStart, this.tokenEnd - this.tokenStart, this.tokenText());
  }
  protected reportMissing(spelling: string) {
    this.report('missing-token', this.pos, 0, spelling);
    this.missing();
  }

  protected expect(kind: number, spelling: string): boolean {
    if (this.kind === kind) {
      this.bump();
      return true;
    }
    this.reportMissing(spelling);
    return false;
  }
  protected atName(): boolean {
    return this.kind === SyntaxKind.Ident || this.kind === SyntaxKind.QuotedIdent;
  }
  protected expectName() {
    if (this.atName()) {
      this.bump();
      return;
    }
    this.report('missing-name', this.pos, 0);
    this.missing();
  }

  /** Goes one level deeper. False when the text nests without end: then the rest of the body was skipped. */
  protected descend(): boolean {
    if (this.depth >= MAX_DEPTH) {
      this.skipTooDeep();
      return false;
    }
    this.depth++;
    return true;
  }
  protected ascend() {
    this.depth--;
  }
  private skipTooDeep() {
    this.problem('too-deep', this.tokenStart, this.tokenEnd - this.tokenStart);
    this.open(SyntaxKind.NotUnderstood);
    while (!this.atBodyEnd()) {
      this.bump();
    }
    this.close();
  }

  /** Skips at least one token, visibly, up to a place where reading can go on. */
  protected skipUntil(canGoOn: () => boolean) {
    this.reportUnexpected();
    this.open(SyntaxKind.NotUnderstood);
    do {
      this.bump();
    } while (!canGoOn());
    this.close();
  }

  /** Nothing of the current body can follow. */
  protected atBodyEnd(): boolean {
    if (this.kind === SyntaxKind.EOF) {
      return true;
    }
    if (this.kind === SyntaxKind.RBrace) {
      return this.closesSection();
    }
    return this.atNextProperty() || this.atDeclaration();
  }
  private atNextProperty(): boolean {
    return (
      this.inProperty &&
      this.kind === SyntaxKind.Ident &&
      this.startsLine() &&
      this.text.charCodeAt(this.tokenEnd) === EQUALS &&
      NEXT_PROPERTY.test(this.text.slice(this.tokenStart, this.tokenEnd))
    );
  }
  protected closesSection(): boolean {
    if (!this.startsLine()) {
      return false;
    }
    const { text } = this;
    const next = skipSpace(text, this.tokenEnd);
    const code = text.charCodeAt(next);
    if (next >= text.length || code === RIGHT_BRACE || code === LEFT_BRACE) {
      return true;
    }
    SECTION_AHEAD.lastIndex = next;
    return SECTION_AHEAD.test(text);
  }

  protected atDeclaration(): boolean {
    switch (this.kind) {
      case SyntaxKind.Procedure:
        return true;
      case SyntaxKind.Event:
        return this.startsLine();
      case SyntaxKind.Local:
        return this.peek() === SyntaxKind.Procedure;
      case SyntaxKind.LBracket:
        ATTRIBUTE.lastIndex = this.tokenStart;
        return this.startsLine() && ATTRIBUTE.test(this.text);
      case SyntaxKind.Begin:
        return this.atDocumentation();
      default:
        return false;
    }
  }
  /** The last `BEGIN … END.` of an object holds nothing but a comment (FMT-051). */
  protected atDocumentation(): boolean {
    return (
      this.kind === SyntaxKind.Begin &&
      !this.inProperty &&
      this.peek(1) === SyntaxKind.End &&
      this.peek(2) === SyntaxKind.Dot
    );
  }

  /** Directly after '.' or '::' a reserved word is a name: a .NET member can be called `Local` (LEX-014). */
  protected memberName() {
    if (isReservedWord(this.kind) && this.tokenStart === this.pos) {
      this.bump(SyntaxKind.Ident);
    } else {
      this.expectName();
    }
  }
}
