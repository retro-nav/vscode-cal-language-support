import { ExpressionParser } from './expressions.ts';
import { K } from './kinds.ts';

/** Statements: chapter 04 of the specification. */
export class StatementParser extends ExpressionParser {
  /** Reads what is declared and passes over local variables and statements: enough for other files to know about this one. */
  declarationsOnly = false;
  /** An ELSE after ';' belongs to the CASE around us, not to an IF by mistake (STM-011). */
  protected elseBelongsToCase = false;

  /** Statements up to END, UNTIL, ELSE or the end of the body. */
  statements() {
    for (;;) {
      if (this.t === K.Semicolon) {
        this.bump();
      } else if (this.atStatementsEnd()) {
        return;
      } else if (this.t === K.Else) {
        this.skipStrayElse();
      } else {
        const start = this.ts;
        this.statement();
        this.endStatement(start);
      }
    }
  }
  private atStatementsEnd(): boolean {
    return this.t === K.End || this.t === K.Until || (this.t === K.Else && this.elseBelongsToCase) || this.atBodyEnd();
  }
  /** Nothing more of a single statement can follow. */
  private atStatementEnd(): boolean {
    const { t } = this;
    return t === K.Semicolon || t === K.End || t === K.Else || t === K.Until || this.atBodyEnd();
  }
  private skipStrayElse() {
    this.report('unexpected', this.ts, this.te - this.ts, 'ELSE');
    this.open(K.NotUnderstood);
    this.bump();
    this.close();
  }
  /** What stands behind the statement that began at `start`, if it is not what should. */
  private endStatement(start: number) {
    if (this.t === K.Semicolon || this.atStatementsEnd()) {
      return;
    }
    const wasRead = this.ts !== start;
    if (wasRead && this.t === K.Else) {
      return;
    }
    if (wasRead && this.startsStatement()) {
      this.report('missing-semicolon', this.pos, 0);
    } else {
      this.skipStatement();
    }
  }
  private skipStatement() {
    if (!this.atBodyEnd()) {
      this.skipUntil(() => this.atStatementEnd());
    }
  }
  private startsStatement(): boolean {
    switch (this.t) {
      case K.Ident:
      case K.QuotedIdent:
      case K.Begin:
      case K.If:
      case K.Case:
      case K.For:
      case K.ForEach:
      case K.While:
      case K.Repeat:
      case K.With:
      case K.AssertError:
      case K.Exit:
        return true;
      default:
        return false;
    }
  }

  private statement() {
    if (this.descend()) {
      this.statementOfKind();
      this.ascend();
    }
  }
  private statementOfKind() {
    switch (this.t) {
      case K.Ident:
      case K.QuotedIdent:
        this.simpleStatement();
        break;
      case K.Begin:
        this.block();
        break;
      case K.If:
        this.ifStatement();
        break;
      case K.Case:
        this.caseStatement();
        break;
      case K.For:
        this.forStatement();
        break;
      case K.ForEach:
        this.forEachStatement();
        break;
      case K.While:
        this.whileStatement();
        break;
      case K.With:
        this.withStatement();
        break;
      case K.Repeat:
        this.repeatStatement();
        break;
      case K.AssertError:
        this.assertErrorStatement();
        break;
      case K.Exit:
        this.exitStatement();
        break;
      default:
        this.skipStatement();
    }
  }
  /** The statement after THEN, ELSE, DO or ':'. It may be empty (STM-004). */
  private body() {
    if (!this.atStatementEnd()) {
      this.statement();
    }
  }

  private simpleStatement() {
    if (this.atBreak()) {
      this.open(K.BreakStatement);
      this.bump();
      this.close();
      return;
    }
    this.flush();
    const mark = this.mark();
    this.postfix();
    const isAssignment = this.t >= K.Assign && this.t <= K.SlashAssign;
    if (isAssignment || this.t === K.Eq) {
      this.openAt(mark, K.Assignment);
      if (!isAssignment) {
        this.report('assign-with-equals', this.ts, 1);
      }
      this.bump();
      this.expression();
    } else {
      this.openAt(mark, K.Call);
    }
    this.close();
  }
  /** BREAK is no reserved word: only alone it is the statement (LEX-012). */
  private atBreak(): boolean {
    if (!this.isWord('BREAK')) {
      return false;
    }
    const next = this.peek();
    return next === K.Semicolon || next === K.End || next === K.Else || next === K.Until;
  }

  block() {
    const outer = this.elseBelongsToCase;
    this.elseBelongsToCase = false;
    this.open(K.Block);
    this.bump();
    if (this.declarationsOnly) {
      this.passOver();
    } else {
      this.statements();
    }
    this.expect(K.End, 'END');
    this.close();
    this.elseBelongsToCase = outer;
  }
  /** Up to the END of this block. */
  private passOver() {
    let openBlocks = 0;
    let isBehindDot = false; // there every word is a name (LEX-014)
    while (this.t !== K.EOF) {
      if (!isBehindDot) {
        if (this.atBodyEnd() || (this.t === K.End && openBlocks === 0)) {
          break;
        }
        openBlocks += this.blocksOpened();
      }
      isBehindDot = this.t === K.Dot;
      this.scan();
    }
    this.raw();
  }
  private blocksOpened(): number {
    if (this.t === K.Begin || this.t === K.Case) {
      return 1;
    }
    return this.t === K.End ? -1 : 0;
  }

  private ifStatement() {
    this.open(K.IfStatement);
    this.bump();
    this.expression();
    this.expect(K.Then, 'THEN');
    this.body();
    if (this.t === K.Semicolon && !this.elseBelongsToCase && this.peek() === K.Else) {
      this.report('semicolon-before-else', this.ts, 1); // STM-002
      this.bump();
    }
    if (this.t === K.Else) {
      this.bump();
      this.body();
    }
    this.close();
  }

  private caseStatement() {
    const outer = this.elseBelongsToCase;
    this.open(K.CaseStatement);
    this.bump();
    this.expression();
    this.expect(K.Of, 'OF');
    this.elseBelongsToCase = true;
    while (this.t !== K.End && this.t !== K.Else && this.t !== K.Until && !this.atBodyEnd()) {
      if (this.t === K.Semicolon) {
        this.bump();
      } else {
        this.caseLine();
      }
    }
    if (this.t === K.Else) {
      this.elseBelongsToCase = false;
      this.open(K.CaseElse);
      this.bump();
      this.statements();
      this.close();
    }
    this.expect(K.End, 'END');
    this.close();
    this.elseBelongsToCase = outer;
  }
  private caseLine() {
    const start = this.ts;
    this.open(K.CaseLine);
    this.rangeList(K.Colon);
    this.expect(K.Colon, ':');
    this.body();
    this.close();
    if (this.ts === start) {
      this.skipStatement();
    } else if (!this.atStatementEnd()) {
      this.endCaseLine();
    }
    if (this.ts === start && !this.atBodyEnd()) {
      this.bump();
    }
  }
  private endCaseLine() {
    if (this.startsExpression()) {
      this.report('missing-semicolon', this.pos, 0);
    } else {
      this.skipStatement();
    }
  }

  private forStatement() {
    this.open(K.ForStatement);
    this.bump();
    this.postfix();
    this.expect(K.Assign, ':=');
    this.expression();
    if (this.t === K.DownTo) {
      this.bump();
    } else {
      this.expect(K.To, 'TO');
    }
    this.expression();
    this.doBody();
  }
  private forEachStatement() {
    this.open(K.ForEachStatement);
    this.bump();
    this.expectName();
    this.expect(K.In, 'IN');
    this.expression();
    this.doBody();
  }
  private whileStatement() {
    this.open(K.WhileStatement);
    this.bump();
    this.expression();
    this.doBody();
  }
  private withStatement() {
    this.open(K.WithStatement);
    this.bump();
    this.postfix();
    this.doBody();
  }
  /** `DO` with its statement, the end of the node that is open. */
  private doBody() {
    this.expect(K.Do, 'DO');
    this.body();
    this.close();
  }
  private repeatStatement() {
    const outer = this.elseBelongsToCase;
    this.elseBelongsToCase = false;
    this.open(K.RepeatStatement);
    this.bump();
    this.statements();
    if (this.expect(K.Until, 'UNTIL')) {
      this.expression();
    }
    this.close();
    this.elseBelongsToCase = outer;
  }
  private assertErrorStatement() {
    this.open(K.AssertErrorStatement);
    this.bump();
    this.body();
    this.close();
  }
  private exitStatement() {
    this.open(K.ExitStatement);
    this.bump();
    if (this.t === K.LParen) {
      this.bump();
      if (this.t !== K.RParen) {
        this.expression();
      }
      this.expect(K.RParen, ')');
    }
    this.close();
  }
}
