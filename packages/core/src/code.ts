import { isSpace } from './chars.ts';
import { K } from './kinds.ts';
import { Lexer } from './lexer.ts';

const MAX_DEPTH = 400;
const ATTRIBUTE = /\[\s*[A-Za-z]+\s*(?:\([^\r\n]*\))?\s*\]\s*(?:\[|LOCAL\b|PROCEDURE\b|\/\/|\{)/iy;
const SECTION_AHEAD = /(?:OBJECT |[A-Z][A-Z-]{2,}[ \t]*[\r\n]+[ \t]*\{)/y;

/** Statements, expressions and declarations: chapters 04 to 06 of the specification. */
export class CodeParser extends Lexer {
  /** An ELSE after ';' belongs to the CASE around us, not to an IF by mistake (STM-011). */
  private caseElse = false;
  /** Reads what is declared and passes over local variables and statements: enough for other files to know about this one. */
  declarationsOnly = false;
  private depth = 0;

  // ---- problems

  /** One mistake gives one error: nothing more is reported until something was read. */
  protected report(code: Parameters<Lexer['problem']>[0], at: number, width: number, detail?: string) {
    if (this.lastProblem === this.ts) {
      return;
    }
    this.lastProblem = this.ts;
    if (this.torn) {
      this.flush();
      return;
    } // the comment belongs to what it broke, so that both are read again together
    this.problem(code, at, width, detail);
  }
  private expect(kind: number, spelling: string): boolean {
    if (this.t === kind) {
      this.bump();
      return true;
    }
    this.report('missing-token', this.pos, 0, spelling);
    this.missing();
    return false;
  }
  private expectName(): boolean {
    if (this.t === K.Ident || this.t === K.QuotedIdent) {
      this.bump();
      return true;
    }
    this.report('missing-name', this.pos, 0);
    this.missing();
    return false;
  }

  /** Directly after '.' or '::' a reserved word is a name: a .NET member can be called `Local` (LEX-014). */
  private memberName() {
    if (this.t >= K.And && this.t <= K.Xor && this.ts === this.pos) {
      this.bump(K.Ident);
    } else {
      this.expectName();
    }
  }

  // ---- recovery

  private closesSection(): boolean {
    if (!this.startsLine()) {
      return false;
    }
    const { text } = this;
    let i = this.te;
    while (i < text.length && isSpace(text.charCodeAt(i))) {
      i++;
    }
    if (i >= text.length || text[i] === '}' || text[i] === '{') {
      return true;
    }
    SECTION_AHEAD.lastIndex = i;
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
  private atDocumentation(): boolean {
    return !this.inProperty && this.peek(1) === K.End && this.peek(2) === K.Dot;
  }

  /** Nothing of the current body can follow. */
  private atBodyEnd(): boolean {
    if (this.t === K.EOF) {
      return true;
    }
    if (this.t === K.RBrace) {
      return this.closesSection();
    }
    if (this.inProperty && this.t === K.Ident && this.startsLine() && this.text.charCodeAt(this.te) === 61) {
      return /^(?:On[A-Z]|[A-Z][A-Za-z]+(?:ML|Expr|ID|Type|Link|View|Class|Formula|Relation|List|Table)$)/.test(
        this.text.slice(this.ts, this.te),
      );
    }
    return this.atDeclaration();
  }
  /** Skips what cannot be read, visibly, up to a place where reading can go on. */
  private skipStatement() {
    if (this.atBodyEnd()) {
      return;
    }
    this.report('unexpected', this.ts, this.te - this.ts, this.tokenText());
    this.open(K.NotUnderstood);
    do {
      this.bump();
    } while (
      this.t !== K.Semicolon &&
      this.t !== K.End &&
      this.t !== K.Until &&
      this.t !== K.Else &&
      !this.atBodyEnd()
    );
    this.close();
  }

  // ---- statements

  /** Statements up to END, UNTIL, ELSE or the end of the body. */
  statements() {
    for (;;) {
      if (this.t === K.Semicolon) {
        this.bump();
        continue;
      }
      if (this.t === K.End || this.t === K.Until || this.atBodyEnd()) {
        return;
      }
      if (this.t === K.Else) {
        if (this.caseElse) {
          return;
        }
        this.report('unexpected', this.ts, this.te - this.ts, 'ELSE');
        this.open(K.NotUnderstood);
        this.bump();
        this.close();
        continue;
      }
      const from = this.ts;
      this.statement();
      if (this.t === K.Semicolon) {
        continue;
      }
      if (this.t === K.End || this.t === K.Until || (this.t === K.Else && this.caseElse) || this.atBodyEnd()) {
        return;
      }
      if (this.ts === from) {
        this.skipStatement();
        continue;
      }
      if (this.t === K.Else) {
        continue;
      }
      if (this.startsStatement()) {
        this.report('missing-semicolon', this.pos, 0);
      } else {
        this.skipStatement();
      }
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
    if (this.depth >= MAX_DEPTH) {
      this.tooDeep();
      return;
    }
    this.depth++;
    switch (this.t) {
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
        this.open(K.WhileStatement);
        this.bump();
        this.expression();
        this.expect(K.Do, 'DO');
        this.body();
        this.close();
        break;
      case K.With:
        this.open(K.WithStatement);
        this.bump();
        this.postfix();
        this.expect(K.Do, 'DO');
        this.body();
        this.close();
        break;
      case K.Repeat:
        this.repeatStatement();
        break;
      case K.AssertError:
        this.open(K.AssertErrorStatement);
        this.bump();
        this.body();
        this.close();
        break;
      case K.Exit:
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
        break;
      case K.Ident:
      case K.QuotedIdent:
        this.simpleStatement();
        break;
      default:
        this.skipStatement();
    }
    this.depth--;
  }
  private tooDeep() {
    this.problem('too-deep', this.ts, this.te - this.ts);
    this.open(K.NotUnderstood);
    while (!this.atBodyEnd()) {
      this.bump();
    }
    this.close();
  }
  /** The statement after THEN, ELSE, DO or ':'. It may be empty (STM-004). */
  private body() {
    if (this.t === K.Semicolon || this.t === K.End || this.t === K.Else || this.t === K.Until || this.atBodyEnd()) {
      return;
    }
    this.statement();
  }
  private simpleStatement() {
    if (this.isWord('BREAK')) {
      const next = this.peek();
      if (next === K.Semicolon || next === K.End || next === K.Else || next === K.Until) {
        // LEX-012
        this.open(K.BreakStatement);
        this.bump();
        this.close();
        return;
      }
    }
    this.flush();
    const mark = this.mark();
    this.postfix();
    if (this.t >= K.Assign && this.t <= K.SlashAssign) {
      this.openAt(mark, K.Assignment);
      this.bump();
      this.expression();
    } else if (this.t === K.Eq) {
      this.openAt(mark, K.Assignment);
      this.report('assign-with-equals', this.ts, 1);
      this.bump();
      this.expression();
    } else {
      this.openAt(mark, K.Call);
    }
    this.close();
  }
  block() {
    const outer = this.caseElse;
    this.caseElse = false;
    this.open(K.Block);
    this.bump();
    if (this.declarationsOnly) {
      this.passOver();
    } else {
      this.statements();
    }
    this.expect(K.End, 'END');
    this.close();
    this.caseElse = outer;
  }
  /** Up to the END of this block. */
  private passOver() {
    let depth = 0;
    let afterDot = false; // behind a dot every word is a name (LEX-014)
    for (; !afterDot || this.t === K.EOF ? !this.atBodyEnd() : true; this.scan()) {
      if (!afterDot) {
        if (this.t === K.Begin || this.t === K.Case) {
          depth++;
        } else if (this.t === K.End && depth-- === 0) {
          break;
        }
      }
      afterDot = this.t === K.Dot;
    }
    this.raw();
  }
  private ifStatement() {
    this.open(K.IfStatement);
    this.bump();
    this.expression();
    this.expect(K.Then, 'THEN');
    this.body();
    if (this.t === K.Semicolon && !this.caseElse && this.peek() === K.Else) {
      // STM-002
      this.report('semicolon-before-else', this.ts, 1);
      this.bump();
    }
    if (this.t === K.Else) {
      this.bump();
      this.body();
    }
    this.close();
  }
  private caseStatement() {
    const outer = this.caseElse;
    this.open(K.CaseStatement);
    this.bump();
    this.expression();
    this.expect(K.Of, 'OF');
    this.caseElse = true;
    while (this.t !== K.End && this.t !== K.Else && this.t !== K.Until && !this.atBodyEnd()) {
      if (this.t === K.Semicolon) {
        this.bump();
        continue;
      }
      const from = this.ts;
      this.open(K.CaseLine);
      this.elements(K.Colon);
      this.expect(K.Colon, ':');
      this.body();
      this.close();
      if (this.ts === from) {
        this.skipStatement();
      } else if (
        this.t !== K.Semicolon &&
        this.t !== K.End &&
        this.t !== K.Else &&
        this.t !== K.Until &&
        !this.atBodyEnd()
      ) {
        if (this.startsExpression()) {
          this.report('missing-semicolon', this.pos, 0);
        } else {
          this.skipStatement();
        }
      }
      if (this.ts === from && !this.atBodyEnd()) {
        this.bump();
      }
    }
    if (this.t === K.Else) {
      this.caseElse = false;
      this.open(K.CaseElse);
      this.bump();
      this.statements();
      this.close();
    }
    this.expect(K.End, 'END');
    this.close();
    this.caseElse = outer;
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
    this.expect(K.Do, 'DO');
    this.body();
    this.close();
  }
  private forEachStatement() {
    this.open(K.ForEachStatement);
    this.bump();
    this.expectName();
    this.expect(K.In, 'IN');
    this.expression();
    this.expect(K.Do, 'DO');
    this.body();
    this.close();
  }
  private repeatStatement() {
    const outer = this.caseElse;
    this.caseElse = false;
    this.open(K.RepeatStatement);
    this.bump();
    this.statements();
    if (this.expect(K.Until, 'UNTIL')) {
      this.expression();
    }
    this.close();
    this.caseElse = outer;
  }

  // ---- expressions. Operators of one level form one flat node, read from the left (EXP-002): long sums do not nest.

  protected startsExpression(): boolean {
    const { t } = this;
    return (
      (t >= K.Ident && t <= K.String) ||
      t === K.LParen ||
      t === K.Not ||
      t === K.Plus ||
      t === K.Minus ||
      t === K.True ||
      t === K.False
    );
  }
  expression() {
    if (this.depth >= MAX_DEPTH) {
      this.tooDeep();
      return;
    }
    this.depth++;
    this.flush();
    const mark = this.mark();
    this.sum();
    if (this.atRelation()) {
      this.openAt(mark, K.Comparison);
      do {
        const isIn = this.t === K.In;
        this.bump();
        if (isIn && this.t === K.LBracket) {
          this.set();
        } else {
          this.sum();
        }
      } while (this.atRelation());
      this.close();
    }
    this.depth--;
  }
  private atRelation() {
    return (this.t >= K.Eq && this.t <= K.GreaterEq) || this.t === K.In;
  }
  private sum() {
    this.flush();
    const mark = this.mark();
    this.product();
    if (this.t !== K.Plus && this.t !== K.Minus && this.t !== K.Or) {
      return;
    }
    this.openAt(mark, K.Sum);
    do {
      this.bump();
      this.product();
    } while (this.t === K.Plus || this.t === K.Minus || this.t === K.Or);
    this.close();
  }
  private atFactor() {
    const { t } = this;
    return t === K.Star || t === K.Slash || t === K.Div || t === K.Mod || t === K.And || t === K.Xor;
  }
  private product() {
    this.flush();
    const mark = this.mark();
    this.unary();
    if (!this.atFactor()) {
      return;
    }
    this.openAt(mark, K.Product);
    do {
      this.bump();
      this.unary();
    } while (this.atFactor());
    this.close();
  }
  private unary() {
    if (this.t !== K.Not && this.t !== K.Minus && this.t !== K.Plus) {
      this.postfix();
      return;
    }
    this.open(K.Unary);
    do {
      this.bump();
    } while (this.t === K.Not || this.t === K.Minus || this.t === K.Plus);
    this.postfix();
    this.close();
  }
  private postfix() {
    this.flush();
    const mark = this.mark();
    if (this.t === K.LParen) {
      this.open(K.Parenthesized);
      this.bump();
      this.expression();
      this.expect(K.RParen, ')');
      this.close();
    } else if ((this.t >= K.Ident && this.t <= K.String) || this.t === K.True || this.t === K.False) {
      this.bump();
    } else {
      this.report('missing-expression', this.pos, 0);
      this.missing();
      return;
    }
    let wrapped = false;
    for (;;) {
      const { t } = this;
      if (t !== K.Dot && t !== K.ColonColon && t !== K.LBracket && t !== K.LParen) {
        break;
      }
      if (t === K.LBracket && this.atDeclaration()) {
        break;
      }
      if (!wrapped) {
        this.openAt(mark, K.Postfix);
        wrapped = true;
      }
      if (t === K.Dot) {
        this.open(K.Member);
        this.bump();
        this.memberName();
      } else if (t === K.ColonColon) {
        this.open(K.OptionAccess);
        this.bump();
        if (this.t === K.Integer) {
          this.bump();
        } else {
          this.memberName();
        }
      } else if (t === K.LBracket) {
        this.open(K.Index);
        this.bump();
        this.list(K.RBracket, false);
        this.expect(K.RBracket, ']');
      } else {
        this.open(K.Arguments);
        this.bump();
        this.list(K.RParen, false);
        this.expect(K.RParen, ')');
      }
      this.close();
    }
    if (wrapped) {
      this.close();
    }
  }
  private set() {
    this.open(K.Set);
    this.bump();
    this.elements(K.RBracket);
    this.expect(K.RBracket, ']');
    this.close();
  }
  private elements(end: number) {
    this.list(end, true);
  }
  private list(end: number, ranges: boolean) {
    if (this.t === end) {
      return;
    }
    for (;;) {
      if (this.t === K.Comma) {
        // F(,2)
        this.report('skipped-argument', this.ts, 1);
        this.missing();
      } else if (ranges) {
        this.element();
      } else {
        this.expression();
      }
      if (this.t !== K.Comma) {
        return;
      }
      this.bump();
      if (this.t === end) {
        this.report('missing-expression', this.pos, 0);
        this.missing();
        return;
      }
    }
  }
  private element() {
    this.flush();
    const mark = this.mark();
    if (this.t !== K.DotDot) {
      this.expression();
    }
    if (this.t !== K.DotDot) {
      return;
    }
    this.openAt(mark, K.Range);
    this.bump();
    if (this.startsExpression()) {
      this.expression();
    }
    this.close();
  }

  // ---- declarations

  varSection() {
    this.open(K.VarSection);
    if (this.t === K.Var) {
      this.bump();
    } else {
      this.missing();
    }
    while (!(this.t === K.Begin || this.t === K.End || this.atBodyEnd() || this.atStatement())) {
      if (this.t === K.Semicolon) {
        this.bump();
        continue;
      } // DCL-005
      const from = this.ts;
      if (this.t === K.Ident || this.t === K.QuotedIdent || (this.t >= K.And && this.peek() === K.At)) {
        this.varDecl();
      }
      if (this.ts === from) {
        this.report('unexpected', this.ts, this.te - this.ts, this.tokenText());
        this.open(K.NotUnderstood);
        do {
          this.bump();
        } while (this.t !== K.Semicolon && this.t !== K.Begin && !this.atBodyEnd() && !this.startsLine());
        if (this.t === K.Semicolon) {
          this.bump();
        }
        this.close();
      }
    }
    this.close();
  }
  /** Statements in a VAR section: their BEGIN is missing. */
  private atStatement(): boolean {
    if (
      this.t === K.If ||
      this.t === K.Case ||
      this.t === K.For ||
      this.t === K.ForEach ||
      this.t === K.While ||
      this.t === K.With ||
      this.t === K.Repeat ||
      this.t === K.Exit
    ) {
      return this.peek() !== K.At;
    }
    if (this.t !== K.Ident && this.t !== K.QuotedIdent) {
      return false;
    }
    const next = this.peek();
    return next === K.Assign || next === K.LParen || next === K.Dot || next === K.LBracket;
  }
  private declarationNumber() {
    if (this.t !== K.At) {
      return;
    }
    this.open(K.DeclarationNumber);
    this.bump();
    if (this.t === K.Minus) {
      this.bump(); // FMT-052
    }
    this.expect(K.Integer, 'number');
    this.close();
  }
  private varDecl() {
    this.open(K.VarDecl);
    this.bump();
    this.declarationNumber();
    if (this.expect(K.Colon, ':')) {
      this.type();
    }
    this.endOfDeclaration();
    this.close();
  }
  private endOfDeclaration() {
    if (this.t === K.Semicolon) {
      this.bump();
      return;
    }
    if (this.t !== K.EOF && !this.startsLine() && !this.atBodyEnd()) {
      this.report('unexpected', this.ts, this.te - this.ts, this.tokenText());
      this.open(K.NotUnderstood);
      do {
        this.bump();
      } while (this.t !== K.Semicolon && !this.startsLine() && !this.atBodyEnd());
      this.close();
      if (this.t === K.Semicolon) {
        this.bump();
      }
    } else {
      this.report('missing-token', this.pos, 0, ';');
      this.missing();
    }
  }
  private type() {
    if (this.isWord('TEXTCONST')) {
      this.textConst();
      return;
    }
    this.open(K.Type);
    if (this.t === K.Array) {
      this.bump();
      if (this.expect(K.LBracket, '[')) {
        this.list(K.RBracket, false);
        this.expect(K.RBracket, ']');
      }
      this.expect(K.Of, 'OF');
    }
    if (this.t === K.Temporary) {
      this.bump();
    }
    if (this.t === K.String) {
      this.bump(); // the values of an option (TYP-015)
    } else if (this.t === K.Ident) {
      this.bump();
      if (this.t === K.LBracket) {
        this.bump();
        this.expect(K.Integer, 'length');
        this.expect(K.RBracket, ']');
      } else if (this.t === K.Integer || this.t === K.QuotedIdent) {
        this.bump();
      }
      while (this.t === K.Ident && !this.startsLine()) {
        // TYP-019
        this.open(K.Modifier);
        this.bump();
        if (this.t === K.LParen) {
          this.bump();
          this.expectName();
          this.expect(K.RParen, ')');
        }
        this.close();
      }
    } else {
      this.report('missing-token', this.pos, 0, 'type');
      this.missing();
    }
    this.close();
  }
  private textConst() {
    this.open(K.TextConst);
    this.bump();
    for (;;) {
      // DCL-013: fragments with or without a comma
      this.extendText();
      if (this.t === K.String) {
        this.bump();
      } else if (this.t === K.Comma) {
        this.bump();
      } else {
        break;
      }
    }
    this.close();
  }
  private parameters() {
    this.open(K.Parameters);
    if (this.expect(K.LParen, '(')) {
      while (this.t !== K.RParen && !this.atBodyEnd() && this.t !== K.Begin && this.t !== K.Colon) {
        const from = this.ts;
        this.open(K.Parameter);
        if (this.t === K.Var) {
          this.bump();
        }
        this.expectName();
        this.declarationNumber();
        if (this.expect(K.Colon, ':')) {
          this.type();
        }
        this.close();
        if (this.t === K.Semicolon) {
          this.bump();
          continue;
        }
        if (this.t === K.RParen) {
          break;
        }
        if (this.ts === from || this.t !== K.Var) {
          this.report('unexpected', this.ts, this.te - this.ts, this.tokenText());
          this.open(K.NotUnderstood);
          do {
            this.bump();
          } while (this.t !== K.Semicolon && this.t !== K.RParen && !this.startsLine() && !this.atBodyEnd());
          this.close();
          if (this.t === K.Semicolon) {
            this.bump();
          } else if (this.t !== K.RParen) {
            break;
          }
        }
      }
      this.expect(K.RParen, ')');
    }
    this.close();
  }
  private attribute() {
    this.open(K.Attribute);
    this.bump();
    this.expectName();
    if (this.t === K.LParen) {
      this.bump();
      while (this.t !== K.RParen && this.t !== K.RBracket && !this.atBodyEnd()) {
        this.open(K.AttributeArgument);
        if (this.t === K.Comma) {
          this.missing(); // DCL-030: arguments can be empty, and their position counts
        }
        while (this.t !== K.Comma && this.t !== K.RParen && this.t !== K.RBracket && !this.atBodyEnd()) {
          this.bump();
        }
        this.close();
        if (this.t === K.Comma) {
          this.bump();
        }
      }
      this.expect(K.RParen, ')');
    }
    this.expect(K.RBracket, ']');
    this.close();
  }
  /** A function with its attributes, or an event handler. */
  protected function() {
    this.open(this.t === K.Event ? K.EventHandler : K.Function);
    while (this.t === K.LBracket) {
      this.attribute();
    }
    if (this.t === K.Event) {
      this.bump();
      this.expectName();
      this.declarationNumber();
      this.expect(K.ColonColon, '::');
      this.expectName();
      this.declarationNumber();
    } else {
      if (this.t === K.Local) {
        this.bump();
      }
      if (!this.expect(K.Procedure, 'PROCEDURE')) {
        this.close();
        return;
      }
      this.expectName();
      this.declarationNumber(); // DCL-024: the number can be missing
    }
    this.parameters();
    if (this.t === K.Colon || this.t === K.Ident || this.t === K.QuotedIdent || this.t === K.At) {
      // DCL-021
      this.open(K.ReturnValue);
      if (this.t === K.Ident || this.t === K.QuotedIdent) {
        this.bump();
      }
      this.declarationNumber();
      if (this.expect(K.Colon, ':')) {
        this.type();
      }
      this.close();
    }
    this.expect(K.Semicolon, ';');
    this.localsAndBody();
    this.close();
  }
  /** `VAR … BEGIN … END;`, the common part of functions and triggers. */
  protected localsAndBody() {
    this.caseElse = false;
    if (this.declarationsOnly && this.t === K.Var) {
      while (this.t !== K.Begin && !this.atBodyEnd()) {
        this.scan();
      }
      this.raw();
    } else if (this.t === K.Var) {
      this.varSection();
    } else if ((this.t === K.Ident || this.t === K.QuotedIdent) && this.peek() === K.At) {
      this.report('missing-token', this.pos, 0, 'VAR');
      this.varSection();
    }
    if (this.t === K.Begin && !this.atDocumentation()) {
      this.block();
      this.expect(K.Semicolon, ';');
      return;
    }
    this.report('missing-token', this.pos, 0, 'BEGIN');
    this.missing();
    if (this.atBodyEnd() || this.t === K.Begin) {
      return;
    }
    this.open(K.Block); // the statements are there all the same
    this.statements();
    this.expect(K.End, 'END');
    this.close();
    this.expect(K.Semicolon, ';');
  }

  /** The inside of a CODE section (FMT-050). */
  protected codeSection() {
    this.start();
    let documented = false;
    while (!this.atSectionEnd()) {
      documented = this.declaration() || documented;
    }
    if (!documented && this.t !== K.EOF) {
      this.missing();
    }
  }
  private atSectionEnd() {
    return this.t === K.EOF || (this.t === K.RBrace && this.closesSection());
  }
  /** One part of a CODE section. True for the documentation, which is the last. */
  private declaration(): boolean {
    if (this.t === K.Var) {
      this.varSection();
    } else if (this.t === K.Begin && this.atDocumentation()) {
      this.documentation();
      return true;
    } else if (this.atDeclaration()) {
      this.function();
    } else {
      this.report('unexpected', this.ts, this.te - this.ts, this.tokenText());
      this.open(K.NotUnderstood);
      do {
        this.bump();
      } while (this.t !== K.Var && !this.atBodyEnd());
      this.close();
    }
    return false;
  }
  /** Reads parts of a CODE section until `known` says that the text goes on as before. False when that does not happen soon. */
  protected declarations(known: (at: number) => boolean): boolean {
    this.start();
    for (let n = 0; n < 50 && !this.atSectionEnd(); n++) {
      if (!this.torn && known(this.ts) && this.atDeclaration()) {
        this.flush();
        return true;
      }
      if (this.declaration()) {
        return false;
      }
    }
    return false;
  }
  /** Reads one of them again; an empty gap when an edit has made it something else. */
  protected documentationOrFunction(isFunction: boolean) {
    const documentation = this.t === K.Begin && this.atDocumentation();
    if (documentation && !isFunction) {
      this.documentation();
    } else if (isFunction && !documentation && this.atDeclaration()) {
      this.function();
    } else {
      this.open(K.NotUnderstood);
      this.close();
    }
  }
  private documentation() {
    this.open(K.DocumentationTrigger);
    this.bump();
    this.bump();
    this.bump();
    this.close();
  }
}
