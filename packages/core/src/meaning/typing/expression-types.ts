import { literalValue } from '../../syntax/text-literal.ts';
import type { Binding } from '../binding/binding.ts';
import { unproven } from '../binding/call-forms.ts';
import type { Placed } from '../../document/document.ts';
import { endOf, indexesIn, isName, solidChildrenOf } from '../../document/place-queries.ts';
import { resultOfOperator, resultOfSign } from '../../platform/type-rules.ts';
import { type Type, UNKNOWN, elementOf } from '../../platform/types.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';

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
export const partsOf = solidChildrenOf;

const SEPARATORS = new Set<number>([
  SyntaxKind.LParen,
  SyntaxKind.RParen,
  SyntaxKind.LBracket,
  SyntaxKind.RBracket,
  SyntaxKind.Comma,
  SyntaxKind.DotDot,
]);
export const isSeparator = ({ node }: Placed): boolean => SEPARATORS.has(node.kind);
/** The values in brackets or in a range. */
export const valuesIn = (place: Placed): Placed[] => partsOf(place).filter((part) => !isSeparator(part));

/** A larger number is a `BigInteger` (LEX-020). */
const LARGEST_INTEGER = 2_147_483_647;

const LONGEST_INDEX = 100;

function placesIn(whole: Placed): Placed[] {
  const places: Placed[] = [];
  const waiting = [whole];
  for (let place = waiting.pop(); place; place = waiting.pop()) {
    places.push(place);
    if (place.node.children) {
      waiting.push(...partsOf(place).reverse());
    }
  }
  return places;
}

/** The types of expressions, from the names in them (TYP-040 to TYP-050). */
export class ExpressionTypes {
  /** By where they begin. */
  private readonly names = new Map<number, Binding>();
  private readonly text: string;
  private readonly read = new Map<Placed, readonly Placed[]>();

  constructor(text: string, bindings: Iterable<Binding>) {
    this.text = text;
    for (const binding of bindings) {
      this.names.set(binding.start, binding);
    }
  }

  /** The place and everything in it, without blanks and comments, in the order of the text. Many checks ask, so it is read once. */
  placesIn(whole: Placed): readonly Placed[] {
    const places = this.read.get(whole) ?? placesIn(whole);
    this.read.set(whole, places);
    return places;
  }

  /** As it is written; of a text what stands between its quotes. */
  textOf(place: Placed): string {
    const written = this.text.slice(place.start, endOf(place));
    return place.node.kind === SyntaxKind.String ? literalValue(written) : written;
  }

  /** `Rec.Name` and `Rec[1].Name`: only a member of it is used. */
  isFollowedByDot(end: number): boolean {
    return /^(?:\[[^\]]*\])?\s*\./.test(this.text.slice(end, end + LONGEST_INDEX));
  }

  /** `kind` is empty when the type is not known. */
  of(place: Placed): Type {
    const { kind } = place.node;
    const literal = LITERALS.get(kind);
    if (kind === SyntaxKind.Integer && Number(this.text.slice(place.start, endOf(place))) > LARGEST_INTEGER) {
      return { kind: 'BigInteger' };
    }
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
    return this.certain(place)?.type ?? UNKNOWN;
  }

  /** What a name means, or the last name in `Rec.Lines[1].Amount`; nothing where it could mean something else (SEM-100). */
  certain(place: Placed): Binding | undefined {
    if (isName(place)) {
      const name = this.names.get(place.start);
      return name && !name.unsure && !name.mayDiffer && !unproven(name) ? name : undefined;
    }
    const last = partsOf(place).findLast((part) => isName(part) || part.node.kind === SyntaxKind.Member);
    return last && this.certain(last);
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
    return operand ? resultOfSign(this.of(operand)) : UNKNOWN;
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
