import { ExpressionParser } from './expressions.ts';
import { SyntaxKind } from '../syntax/kinds.ts';

/** Statements: chapter 04 of the specification. */
export class StatementParser extends ExpressionParser {
  /** Reads what is declared and passes over local variables and statements: enough for other files to know about this one. */
  declarationsOnly = false;
  /** An ELSE after ';' belongs to the CASE around us, not to an IF by mistake (STM-011). */
  protected elseBelongsToCase = false;

  /** Statements up to END, UNTIL, ELSE or the end of the body. */
  statements() {
    for (;;) {
      if (this.kind === SyntaxKind.Semicolon) {
        this.bump();
      } else if (this.atStatementsEnd()) {
        return;
      } else if (this.kind === SyntaxKind.Else) {
        this.skipStrayElse();
      } else {
        const start = this.tokenStart;
        this.statement();
        this.endStatement(start);
      }
    }
  }
  private atStatementsEnd(): boolean {
    return (
      this.kind === SyntaxKind.End ||
      this.kind === SyntaxKind.Until ||
      (this.kind === SyntaxKind.Else && this.elseBelongsToCase) ||
      this.atBodyEnd()
    );
  }
  /** Nothing more of a single statement can follow. */
  private atStatementEnd(): boolean {
    const { kind } = this;
    return (
      kind === SyntaxKind.Semicolon ||
      kind === SyntaxKind.End ||
      kind === SyntaxKind.Else ||
      kind === SyntaxKind.Until ||
      this.atBodyEnd()
    );
  }
  private skipStrayElse() {
    this.report('unexpected', this.tokenStart, this.tokenEnd - this.tokenStart, 'ELSE');
    this.open(SyntaxKind.NotUnderstood);
    this.bump();
    this.close();
  }
  /** What stands behind the statement that began at `start`, if it is not what should. */
  private endStatement(start: number) {
    if (this.kind === SyntaxKind.Semicolon || this.atStatementsEnd()) {
      return;
    }
    const wasRead = this.tokenStart !== start;
    if (wasRead && this.kind === SyntaxKind.Else) {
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
    switch (this.kind) {
      case SyntaxKind.Ident:
      case SyntaxKind.QuotedIdent:
      case SyntaxKind.Begin:
      case SyntaxKind.If:
      case SyntaxKind.Case:
      case SyntaxKind.For:
      case SyntaxKind.ForEach:
      case SyntaxKind.While:
      case SyntaxKind.Repeat:
      case SyntaxKind.With:
      case SyntaxKind.AssertError:
      case SyntaxKind.Exit:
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
    switch (this.kind) {
      case SyntaxKind.Ident:
      case SyntaxKind.QuotedIdent:
        this.simpleStatement();
        break;
      case SyntaxKind.Begin:
        this.block();
        break;
      case SyntaxKind.If:
        this.ifStatement();
        break;
      case SyntaxKind.Case:
        this.caseStatement();
        break;
      case SyntaxKind.For:
        this.forStatement();
        break;
      case SyntaxKind.ForEach:
        this.forEachStatement();
        break;
      case SyntaxKind.While:
        this.whileStatement();
        break;
      case SyntaxKind.With:
        this.withStatement();
        break;
      case SyntaxKind.Repeat:
        this.repeatStatement();
        break;
      case SyntaxKind.AssertError:
        this.assertErrorStatement();
        break;
      case SyntaxKind.Exit:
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
      this.open(SyntaxKind.BreakStatement);
      this.bump();
      this.close();
      return;
    }
    this.flush();
    const mark = this.mark();
    this.postfix();
    const isAssignment = this.kind >= SyntaxKind.Assign && this.kind <= SyntaxKind.SlashAssign;
    if (isAssignment || this.kind === SyntaxKind.Eq) {
      this.openAt(mark, SyntaxKind.Assignment);
      if (!isAssignment) {
        this.report('assign-with-equals', this.tokenStart, 1);
      }
      this.bump();
      this.expression();
    } else {
      this.openAt(mark, SyntaxKind.Call);
    }
    this.close();
  }
  /** BREAK is no reserved word: only alone it is the statement (LEX-012). */
  private atBreak(): boolean {
    if (!this.isWord('BREAK')) {
      return false;
    }
    const next = this.peek();
    return (
      next === SyntaxKind.Semicolon || next === SyntaxKind.End || next === SyntaxKind.Else || next === SyntaxKind.Until
    );
  }

  block() {
    const outer = this.elseBelongsToCase;
    this.elseBelongsToCase = false;
    this.open(SyntaxKind.Block);
    this.bump();
    if (this.declarationsOnly) {
      this.passOver();
    } else {
      this.statements();
    }
    this.expect(SyntaxKind.End, 'END');
    this.close();
    this.elseBelongsToCase = outer;
  }
  /** Up to the END of this block. */
  private passOver() {
    let openBlocks = 0;
    let isBehindDot = false; // there every word is a name (LEX-014)
    while (this.kind !== SyntaxKind.EOF) {
      if (!isBehindDot) {
        if (this.atBodyEnd() || (this.kind === SyntaxKind.End && openBlocks === 0)) {
          break;
        }
        openBlocks += this.blocksOpened();
      }
      isBehindDot = this.kind === SyntaxKind.Dot;
      this.scan();
    }
    this.raw();
  }
  private blocksOpened(): number {
    if (this.kind === SyntaxKind.Begin || this.kind === SyntaxKind.Case) {
      return 1;
    }
    return this.kind === SyntaxKind.End ? -1 : 0;
  }

  private ifStatement() {
    this.open(SyntaxKind.IfStatement);
    this.bump();
    this.expression();
    this.expect(SyntaxKind.Then, 'THEN');
    this.body();
    if (this.kind === SyntaxKind.Semicolon && !this.elseBelongsToCase && this.peek() === SyntaxKind.Else) {
      this.report('semicolon-before-else', this.tokenStart, 1); // STM-002
      this.bump();
    }
    if (this.kind === SyntaxKind.Else) {
      this.bump();
      this.body();
    }
    this.close();
  }

  private caseStatement() {
    const outer = this.elseBelongsToCase;
    this.open(SyntaxKind.CaseStatement);
    this.bump();
    this.expression();
    this.expect(SyntaxKind.Of, 'OF');
    this.elseBelongsToCase = true;
    while (
      this.kind !== SyntaxKind.End &&
      this.kind !== SyntaxKind.Else &&
      this.kind !== SyntaxKind.Until &&
      !this.atBodyEnd()
    ) {
      if (this.kind === SyntaxKind.Semicolon) {
        this.bump();
      } else {
        this.caseLine();
      }
    }
    if (this.kind === SyntaxKind.Else) {
      this.elseBelongsToCase = false;
      this.open(SyntaxKind.CaseElse);
      this.bump();
      this.statements();
      this.close();
    }
    this.expect(SyntaxKind.End, 'END');
    this.close();
    this.elseBelongsToCase = outer;
  }
  private caseLine() {
    const start = this.tokenStart;
    this.open(SyntaxKind.CaseLine);
    this.rangeList(SyntaxKind.Colon);
    this.expect(SyntaxKind.Colon, ':');
    this.body();
    this.close();
    if (this.tokenStart === start) {
      this.skipStatement();
    } else if (!this.atStatementEnd()) {
      this.endCaseLine();
    }
    if (this.tokenStart === start && !this.atBodyEnd()) {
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
    this.open(SyntaxKind.ForStatement);
    this.bump();
    this.postfix();
    this.expect(SyntaxKind.Assign, ':=');
    this.expression();
    if (this.kind === SyntaxKind.DownTo) {
      this.bump();
    } else {
      this.expect(SyntaxKind.To, 'TO');
    }
    this.expression();
    this.doBody();
  }
  private forEachStatement() {
    this.open(SyntaxKind.ForEachStatement);
    this.bump();
    this.expectName();
    this.expect(SyntaxKind.In, 'IN');
    this.expression();
    this.doBody();
  }
  private whileStatement() {
    this.open(SyntaxKind.WhileStatement);
    this.bump();
    this.expression();
    this.doBody();
  }
  private withStatement() {
    this.open(SyntaxKind.WithStatement);
    this.bump();
    this.postfix();
    this.doBody();
  }
  /** `DO` with its statement, the end of the node that is open. */
  private doBody() {
    this.expect(SyntaxKind.Do, 'DO');
    this.body();
    this.close();
  }
  private repeatStatement() {
    const outer = this.elseBelongsToCase;
    this.elseBelongsToCase = false;
    this.open(SyntaxKind.RepeatStatement);
    this.bump();
    this.statements();
    if (this.expect(SyntaxKind.Until, 'UNTIL')) {
      this.expression();
    }
    this.close();
    this.elseBelongsToCase = outer;
  }
  private assertErrorStatement() {
    this.open(SyntaxKind.AssertErrorStatement);
    this.bump();
    this.body();
    this.close();
  }
  private exitStatement() {
    this.open(SyntaxKind.ExitStatement);
    this.bump();
    if (this.kind === SyntaxKind.LParen) {
      this.bump();
      if (this.kind !== SyntaxKind.RParen) {
        this.expression();
      }
      this.expect(SyntaxKind.RParen, ')');
    }
    this.close();
  }
}
