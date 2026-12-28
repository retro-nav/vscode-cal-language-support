import { K } from './kinds.ts';
import { RecoveringParser } from './recovery.ts';

/**
 * Expressions: chapter 05 of the specification. Operators of one level form one flat node, read from the left (EXP-002):
 * long sums do not nest.
 */
export class ExpressionParser extends RecoveringParser {
  protected startsExpression(): boolean {
    return this.atLiteralOrName() || this.t === K.LParen || this.atSign();
  }
  private atLiteralOrName(): boolean {
    const { t } = this;
    return (t >= K.Ident && t <= K.String) || t === K.True || t === K.False;
  }
  private atSign(): boolean {
    return this.t === K.Not || this.t === K.Minus || this.t === K.Plus;
  }
  private atRelation(): boolean {
    return (this.t >= K.Eq && this.t <= K.GreaterEq) || this.t === K.In;
  }
  private atTerm(): boolean {
    return this.t === K.Plus || this.t === K.Minus || this.t === K.Or;
  }
  private atFactor(): boolean {
    const { t } = this;
    return t === K.Star || t === K.Slash || t === K.Div || t === K.Mod || t === K.And || t === K.Xor;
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
  private sum() {
    this.flush();
    const mark = this.mark();
    this.product();
    if (!this.atTerm()) {
      return;
    }
    this.openAt(mark, K.Sum);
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
    this.openAt(mark, K.Product);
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
    this.open(K.Unary);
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
    this.openAt(mark, K.Postfix);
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
    if (this.t === K.LParen) {
      this.open(K.Parenthesized);
      this.bump();
      this.expression();
      this.expect(K.RParen, ')');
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
    const { t } = this;
    return t === K.Dot || t === K.LParen || t === K.ColonColon || (t === K.LBracket && !this.atDeclaration());
  }
  private suffix() {
    switch (this.t) {
      case K.Dot:
        this.open(K.Member);
        this.bump();
        this.memberName();
        break;
      case K.ColonColon:
        this.open(K.OptionAccess);
        this.bump();
        this.optionName();
        break;
      case K.LBracket:
        this.open(K.Index);
        this.bump();
        this.expressionList(K.RBracket);
        this.expect(K.RBracket, ']');
        break;
      default:
        this.open(K.Arguments);
        this.bump();
        this.expressionList(K.RParen);
        this.expect(K.RParen, ')');
    }
    this.close();
  }
  private optionName() {
    if (this.t === K.Integer) {
      this.bump();
    } else {
      this.memberName();
    }
  }

  private set() {
    this.open(K.Set);
    this.bump();
    this.rangeList(K.RBracket);
    this.expect(K.RBracket, ']');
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
    if (this.t === end) {
      return;
    }
    for (;;) {
      if (this.t === K.Comma) {
        this.report('skipped-argument', this.ts, 1); // F(,2)
        this.missing();
      } else if (allowsRanges) {
        this.valueOrRange();
      } else {
        this.expression();
      }
      if (this.t !== K.Comma) {
        return;
      }
      this.bump();
      if (this.t === end) {
        this.reportMissingExpression();
        return;
      }
    }
  }
  private valueOrRange() {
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
}
