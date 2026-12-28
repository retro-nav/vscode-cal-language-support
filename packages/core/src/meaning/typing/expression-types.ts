import type { Binding } from '../binding/binding.ts';
import { type Placed, childrenOf } from '../../document/document.ts';
import { indexesIn, isName } from '../../document/place-queries.ts';
import { resultOfOperator } from '../../platform/type-rules.ts';
import { type Type, UNKNOWN, elementOf } from '../../platform/types.ts';
import { SyntaxKind, isTrivia } from '../../syntax/kinds.ts';

const LITERALS = new Map<number, string>([
  [SyntaxKind.Integer, 'Integer'],
  [SyntaxKind.BigInteger, 'BigInteger'],
  [SyntaxKind.Decimal, 'Decimal'],
  [SyntaxKind.Date, 'Date'],
  [SyntaxKind.Time, 'Time'],
  [SyntaxKind.DateTime, 'DateTime'],
  [SyntaxKind.String, 'Text'],
  [SyntaxKind.True, 'Boolean'],
  [SyntaxKind.False, 'Boolean'],
]);

/** What stands in an expression, without blanks and comments. */
export const partsOf = (place: Placed): Placed[] => [...childrenOf(place)].filter(({ node }) => !isTrivia(node.kind));

/** The types of expressions, from the names in them (TYP-040 to TYP-050). */
export class ExpressionTypes {
  /** By where they begin. */
  private readonly names = new Map<number, Binding>();

  constructor(bindings: Iterable<Binding>) {
    for (const binding of bindings) {
      this.names.set(binding.start, binding);
    }
  }

  /** `kind` is empty when the type is not known. */
  of(place: Placed): Type {
    const { kind } = place.node;
    const literal = LITERALS.get(kind);
    if (literal) {
      return { kind: literal };
    }
    switch (kind) {
      case SyntaxKind.Ident:
      case SyntaxKind.QuotedIdent:
        return this.ofName(place);
      case SyntaxKind.Postfix:
        return this.ofPostfix(place);
      case SyntaxKind.Parenthesized:
        return this.ofParenthesized(place);
      case SyntaxKind.Unary:
        return this.ofUnary(place);
      case SyntaxKind.Sum:
      case SyntaxKind.Product:
        return this.ofOperators(place);
      case SyntaxKind.Comparison:
        return { kind: 'Boolean' };
      default:
        return UNKNOWN;
    }
  }

  private ofName(place: Placed): Type {
    return this.meaningOf(place)?.type ?? UNKNOWN;
  }

  /** What a name means, or the last name in `Rec.Lines[1].Amount`. */
  meaningOf(place: Placed): Binding | undefined {
    if (isName(place)) {
      return this.names.get(place.start);
    }
    const last = partsOf(place).findLast((part) => isName(part) || part.node.kind === SyntaxKind.Member);
    return last && this.meaningOf(last);
  }

  private ofParenthesized(place: Placed): Type {
    const inside = partsOf(place).find(
      ({ node }) => node.kind !== SyntaxKind.LParen && node.kind !== SyntaxKind.RParen,
    );
    return inside ? this.of(inside) : UNKNOWN;
  }

  private ofPostfix(place: Placed): Type {
    const [first, ...suffixes] = partsOf(place);
    let type = this.of(first);
    for (const suffix of suffixes) {
      if (suffix.node.kind === SyntaxKind.Index) {
        type = elementOf(type, indexesIn(suffix));
      } else if (suffix.node.kind !== SyntaxKind.Arguments) {
        const name = partsOf(suffix).find(isName);
        type = name ? this.ofName(name) : UNKNOWN;
      }
    }
    return type;
  }

  /** `NOT x`, `-x`, `- -x` */
  private ofUnary(place: Placed): Type {
    const parts = partsOf(place);
    if (parts.some(({ node }) => node.kind === SyntaxKind.Not)) {
      return { kind: 'Boolean' };
    }
    const operand = parts.at(-1);
    return operand ? this.of(operand) : UNKNOWN;
  }

  /** From the left (EXP-002). */
  private ofOperators(place: Placed): Type {
    const [first, ...rest] = partsOf(place);
    let type = this.of(first);
    for (let i = 0; i + 1 < rest.length; i += 2) {
      type = resultOfOperator(rest[i].node.kind, type, this.of(rest[i + 1]));
    }
    return type;
  }
}
