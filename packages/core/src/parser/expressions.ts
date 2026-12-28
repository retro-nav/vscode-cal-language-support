import { SyntaxKind } from '../syntax/kinds.ts';
import { RecoveringParser } from './recovery.ts';

/**
 * Expressions: chapter 05 of the specification. Operators of one level form one flat node, read from the left (EXP-002):
 * long sums do not nest.
 */
export class ExpressionParser extends RecoveringParser {
  protected startsExpression(): boolean {
    return this.atLiteralOrName() || this.kind === SyntaxKind.LParen || this.atSign();
  }
  private atLiteralOrName(): boolean {
    const { kind } = this;
    return (
      (kind >= SyntaxKind.Ident && kind <= SyntaxKind.String) || kind === SyntaxKind.True || kind === SyntaxKind.False
    );
  }
  private atSign(): boolean {
    return this.kind === SyntaxKind.Not || this.kind === SyntaxKind.Minus || this.kind === SyntaxKind.Plus;
  }
  private atRelation(): boolean {
    return (this.kind >= SyntaxKind.Eq && this.kind <= SyntaxKind.GreaterEq) || this.kind === SyntaxKind.In;
  }
  private atTerm(): boolean {
    return this.kind === SyntaxKind.Plus || this.kind === SyntaxKind.Minus || this.kind === SyntaxKind.Or;
  }
  private atFactor(): boolean {
    const { kind } = this;
    return (
      kind === SyntaxKind.Star ||
      kind === SyntaxKind.Slash ||
      kind === SyntaxKind.Div ||
      kind === SyntaxKind.Mod ||
      kind === SyntaxKind.And ||
      kind === SyntaxKind.Xor
    );
  }

  expression() {
    if (this.descend()) {
      this.comparison();
      this.ascend();
    }
  }
  private comparison() {
    this.flush();
    const mark = this.mark();
    this.sum();
    if (!this.atRelation()) {
      return;
    }
    this.openAt(mark, SyntaxKind.Comparison);
    do {
      const isIn = this.kind === SyntaxKind.In;
      this.bump();
      if (isIn && this.kind === SyntaxKind.LBracket) {
        this.set();
      } else {
        this.sum();
      }
    } while (this.atRelation());
    this.close();
  }
  private sum() {
    this.flush();
    const mark = this.mark();
    this.product();
    if (!this.atTerm()) {
      return;
    }
    this.openAt(mark, SyntaxKind.Sum);
    do {
      this.bump();
      this.product();
    } while (this.atTerm());
    this.close();
  }
  private product() {
    this.flush();
    const mark = this.mark();
    this.unary();
    if (!this.atFactor()) {
      return;
    }
    this.openAt(mark, SyntaxKind.Product);
    do {
      this.bump();
      this.unary();
    } while (this.atFactor());
    this.close();
  }
  private unary() {
    if (!this.atSign()) {
      this.postfix();
      return;
    }
    this.open(SyntaxKind.Unary);
    do {
      this.bump();
    } while (this.atSign());
    this.postfix();
    this.close();
  }

  /** A value with everything that hangs on it: members, options, indexes and arguments. */
  protected postfix() {
    this.flush();
    const mark = this.mark();
    if (!this.primary() || !this.atSuffix()) {
      return;
    }
    this.openAt(mark, SyntaxKind.Postfix);
    do {
      this.suffix();
    } while (this.atSuffix());
    this.close();
  }
  /** False when there is no value. */
  private primary(): boolean {
    if (this.atLiteralOrName()) {
      this.bump();
      return true;
    }
    if (this.kind === SyntaxKind.LParen) {
      this.open(SyntaxKind.Parenthesized);
      this.bump();
      this.expression();
      this.expect(SyntaxKind.RParen, ')');
      this.close();
      return true;
    }
    this.reportMissingExpression();
    return false;
  }
  private reportMissingExpression() {
    this.report('missing-expression', this.pos, 0);
    this.missing();
  }
  private atSuffix(): boolean {
    const { kind } = this;
    return (
      kind === SyntaxKind.Dot ||
      kind === SyntaxKind.LParen ||
      kind === SyntaxKind.ColonColon ||
      (kind === SyntaxKind.LBracket && !this.atDeclaration())
    );
  }
  private suffix() {
    switch (this.kind) {
      case SyntaxKind.Dot:
        this.open(SyntaxKind.Member);
        this.bump();
        this.memberName();
        break;
      case SyntaxKind.ColonColon:
        this.open(SyntaxKind.OptionAccess);
        this.bump();
        this.optionName();
        break;
      case SyntaxKind.LBracket:
        this.open(SyntaxKind.Index);
        this.bump();
        this.expressionList(SyntaxKind.RBracket);
        this.expect(SyntaxKind.RBracket, ']');
        break;
      default:
        this.open(SyntaxKind.Arguments);
        this.bump();
        this.expressionList(SyntaxKind.RParen);
        this.expect(SyntaxKind.RParen, ')');
    }
    this.close();
  }
  private optionName() {
    if (this.kind === SyntaxKind.Integer) {
      this.bump();
    } else {
      this.memberName();
    }
  }

  private set() {
    this.open(SyntaxKind.Set);
    this.bump();
    this.rangeList(SyntaxKind.RBracket);
    this.expect(SyntaxKind.RBracket, ']');
    this.close();
  }
  protected expressionList(end: number) {
    this.list(end, false);
  }
  /** As in a set or before the colon of a CASE: expressions, and ranges such as `1..5`. */
  protected rangeList(end: number) {
    this.list(end, true);
  }
  private list(end: number, allowsRanges: boolean) {
    if (this.kind === end) {
      return;
    }
    for (;;) {
      if (this.kind === SyntaxKind.Comma) {
        this.report('skipped-argument', this.tokenStart, 1); // F(,2)
        this.missing();
      } else if (allowsRanges) {
        this.valueOrRange();
      } else {
        this.expression();
      }
      if (this.kind !== SyntaxKind.Comma) {
        return;
      }
      this.bump();
      if (this.kind === end) {
        this.reportMissingExpression();
        return;
      }
    }
  }
  private valueOrRange() {
    this.flush();
    const mark = this.mark();
    if (this.kind !== SyntaxKind.DotDot) {
      this.expression();
    }
    if (this.kind !== SyntaxKind.DotDot) {
      return;
    }
    this.openAt(mark, SyntaxKind.Range);
    this.bump();
    if (this.startsExpression()) {
      this.expression();
    }
    this.close();
  }
}
