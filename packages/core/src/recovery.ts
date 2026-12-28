import { EQUALS, LEFT_BRACE, RIGHT_BRACE, skipSpace } from './chars.ts';
import type { ProblemCode } from './green.ts';
import { K, isReservedWord } from './kinds.ts';
import { Lexer } from './lexer.ts';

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
    if (this.lastProblem === this.ts) {
      return;
    }
    this.lastProblem = this.ts;
    if (this.behindUnclosedComment) {
      this.flush(); // the comment belongs to what it broke, so that both are read again together
      return;
    }
    this.problem(code, at, width, detail);
  }
  protected reportUnexpected() {
    this.report('unexpected', this.ts, this.te - this.ts, this.tokenText());
  }
  protected reportMissing(spelling: string) {
    this.report('missing-token', this.pos, 0, spelling);
    this.missing();
  }

  protected expect(kind: number, spelling: string): boolean {
    if (this.t === kind) {
      this.bump();
      return true;
    }
    this.reportMissing(spelling);
    return false;
  }
  protected atName(): boolean {
    return this.t === K.Ident || this.t === K.QuotedIdent;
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
    this.problem('too-deep', this.ts, this.te - this.ts);
    this.open(K.NotUnderstood);
    while (!this.atBodyEnd()) {
      this.bump();
    }
    this.close();
  }

  /** Skips at least one token, visibly, up to a place where reading can go on. */
  protected skipUntil(canGoOn: () => boolean) {
    this.reportUnexpected();
    this.open(K.NotUnderstood);
    do {
      this.bump();
    } while (!canGoOn());
    this.close();
  }

  /** Nothing of the current body can follow. */
  protected atBodyEnd(): boolean {
    if (this.t === K.EOF) {
      return true;
    }
    if (this.t === K.RBrace) {
      return this.closesSection();
    }
    return this.atNextProperty() || this.atDeclaration();
  }
  private atNextProperty(): boolean {
    return (
      this.inProperty &&
      this.t === K.Ident &&
      this.startsLine() &&
      this.text.charCodeAt(this.te) === EQUALS &&
      NEXT_PROPERTY.test(this.text.slice(this.ts, this.te))
    );
  }
  protected closesSection(): boolean {
    if (!this.startsLine()) {
      return false;
    }
    const { text } = this;
    const next = skipSpace(text, this.te);
    const code = text.charCodeAt(next);
    if (next >= text.length || code === RIGHT_BRACE || code === LEFT_BRACE) {
      return true;
    }
    SECTION_AHEAD.lastIndex = next;
    return SECTION_AHEAD.test(text);
  }

  protected atDeclaration(): boolean {
    switch (this.t) {
      case K.Procedure:
        return true;
      case K.Event:
        return this.startsLine();
      case K.Local:
        return this.peek() === K.Procedure;
      case K.LBracket:
        ATTRIBUTE.lastIndex = this.ts;
        return this.startsLine() && ATTRIBUTE.test(this.text);
      case K.Begin:
        return this.atDocumentation();
      default:
        return false;
    }
  }
  /** The last `BEGIN … END.` of an object holds nothing but a comment (FMT-051). */
  protected atDocumentation(): boolean {
    return this.t === K.Begin && !this.inProperty && this.peek(1) === K.End && this.peek(2) === K.Dot;
  }

  /** Directly after '.' or '::' a reserved word is a name: a .NET member can be called `Local` (LEX-014). */
  protected memberName() {
    if (isReservedWord(this.t) && this.ts === this.pos) {
      this.bump(K.Ident);
    } else {
      this.expectName();
    }
  }
}
