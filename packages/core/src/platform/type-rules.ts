import { SyntaxKind } from '../syntax/kinds.ts';
import { foldCase } from '../text/fold-case.ts';
import { type Type, UNKNOWN } from './types.ts';
import { wordTable } from './word-table.ts';

/** Types between whose values C/AL converts by itself (TYP-030, TYP-032). A type that stands in no group is not judged. */
const GROUPS = wordTable({
  char: 'number',
  byte: 'number',
  option: 'number',
  integer: 'number',
  biginteger: 'number',
  duration: 'number',
  decimal: 'number',
  text: 'text',
  code: 'text',
  boolean: 'boolean',
  date: 'date',
  time: 'time',
  datetime: 'datetime',
  guid: 'guid',
  dateformula: 'dateformula',
  recordid: 'recordid',
  record: 'record',
  codeunit: 'codeunit',
});

/** From the least to the most general (TYP-031). `Duration` has no place in this order. */
const GENERALITY = ['integer', 'biginteger', 'decimal'];
const SMALL_NUMBERS = new Set(['char', 'byte', 'option']);

/** Undefined when nothing can be said about it. */
export const groupOf = ({ kind, array }: Type): string | undefined => (array ? undefined : GROUPS[foldCase(kind)]);

/** `Decimal` where the rules say nothing about one of the two would be a guess, so then the result is unknown. */
function moreGeneral(left: Type, right: Type): Type {
  const levels = [left, right].map(({ kind }) => {
    const name = foldCase(kind);
    return GENERALITY.indexOf(SMALL_NUMBERS.has(name) ? 'integer' : name);
  });
  return levels.includes(-1) ? UNKNOWN : { kind: ['Integer', 'BigInteger', 'Decimal'][Math.max(...levels)] };
}

/** The result of one operator (TYP-040 to TYP-050); unknown when an operand is, or when no rule gives one. */
export function resultOfOperator(operator: number, left: Type, right: Type): Type {
  switch (operator) {
    case SyntaxKind.And:
    case SyntaxKind.Or:
    case SyntaxKind.Xor:
      return { kind: 'Boolean' };
    case SyntaxKind.Plus:
      return sum(left, right);
    case SyntaxKind.Minus:
      return difference(left, right);
    default:
      return groupOf(left) === 'number' && groupOf(right) === 'number' ? product(operator, left, right) : UNKNOWN;
  }
}

function product(operator: number, left: Type, right: Type): Type {
  if (operator === SyntaxKind.Slash) {
    return { kind: 'Decimal' };
  }
  const result = moreGeneral(left, right);
  const isWhole = operator === SyntaxKind.Div || operator === SyntaxKind.Mod;
  return isWhole && result.kind === 'Decimal' ? UNKNOWN : result; // TYP-043 speaks of whole numbers only
}

function sum(left: Type, right: Type): Type {
  const [first, second] = [groupOf(left), groupOf(right)];
  if (first === 'number' && second === 'number') {
    return moreGeneral(left, right);
  }
  if (first === 'text' && second === 'text') {
    return { kind: foldCase(left.kind) === 'code' && foldCase(right.kind) === 'code' ? 'Code' : 'Text' };
  }
  return isMoment(first) && second === 'number' ? { kind: left.kind } : UNKNOWN;
}

function difference(left: Type, right: Type): Type {
  const [first, second] = [groupOf(left), groupOf(right)];
  if (first === 'number' && second === 'number') {
    return moreGeneral(left, right);
  }
  if (!isMoment(first)) {
    return UNKNOWN;
  }
  if (first === second) {
    return { kind: first === 'datetime' ? 'Duration' : 'Integer' };
  }
  return second === 'number' ? { kind: left.kind } : UNKNOWN;
}

const isMoment = (group: string | undefined) => group === 'date' || group === 'time' || group === 'datetime';

/** A text is converted to these and back, and none of them to another (TYP-034, TYP-035). */
const FROM_TEXT = new Set(['guid', 'char', 'byte']);

/** Undefined when one of the two is not known. */
export function isConvertible(from: Type, to: Type): boolean | undefined {
  const [source, target] = [groupOf(from), groupOf(to)];
  if (!source || !target) {
    return undefined;
  }
  return (
    source === target ||
    (source === 'text' && FROM_TEXT.has(foldCase(to.kind))) ||
    (target === 'text' && FROM_TEXT.has(foldCase(from.kind)))
  );
}

/** Does the operator take these two (TYP-040 to TYP-050)? Undefined when one of them is not known. */
export function takesOperands(operator: number, left: Type, right: Type): boolean | undefined {
  const [first, second] = [groupOf(left), groupOf(right)];
  if (!first || !second) {
    return undefined;
  }
  if (first === 'number' && second === 'number') {
    return true;
  }
  if (operator === SyntaxKind.Plus && (first === 'text' || second === 'text')) {
    return isConvertible(left, right);
  }
  const isSum = operator === SyntaxKind.Plus || operator === SyntaxKind.Minus;
  const isDifference = operator === SyntaxKind.Minus && first === second;
  return isSum && isMoment(first) && (second === 'number' || isDifference);
}

/** `-x` and `+x` (TYP-052) */
export function resultOfSign(operand: Type): Type {
  switch (foldCase(operand.kind)) {
    case 'option':
    case 'integer':
      return { kind: 'Integer' };
    case 'decimal':
      return { kind: 'Decimal' };
    default:
      return UNKNOWN;
  }
}
