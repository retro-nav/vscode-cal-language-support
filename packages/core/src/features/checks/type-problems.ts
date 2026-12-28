import type { Placed } from '../../document/document.ts';
import { endOf } from '../../document/place-queries.ts';
import { type ExpressionTypes, partsOf } from '../../meaning/typing/expression-types.ts';
import { isConvertible, resultOfOperator, takesOperands } from '../../platform/type-rules.ts';
import { type Type, typeOf } from '../../platform/types.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import type { CodeProblem } from './code-problem.ts';

/** SEM-005, SEM-006, SEM-007, SEM-014 */
export type TypeProblemCode =
  'impossible-assignment' | 'impossible-argument' | 'impossible-operands' | 'condition-not-boolean' | 'case-on-record';

/** Two types that have to go together: what is wanted or stands first, and what is given or stands behind it. */
export interface TypePair extends CodeProblem<TypeProblemCode> {
  types: [Type, Type];
  /** Undefined when one of them is not known. */
  fits: boolean | undefined;
}

const HAS_CONDITION = new Set<number>([SyntaxKind.IfStatement, SyntaxKind.WhileStatement, SyntaxKind.RepeatStatement]);
const LOGICAL = new Set<number>([SyntaxKind.And, SyntaxKind.Or, SyntaxKind.Xor]);
const SEPARATORS = new Set<number>([
  SyntaxKind.LParen,
  SyntaxKind.RParen,
  SyntaxKind.LBracket,
  SyntaxKind.RBracket,
  SyntaxKind.Comma,
  SyntaxKind.DotDot,
]);
/** `+=` calculates with `+`. */
const OPERATOR_OF_ASSIGNMENT = new Map<number, number>([
  [SyntaxKind.PlusAssign, SyntaxKind.Plus],
  [SyntaxKind.MinusAssign, SyntaxKind.Minus],
  [SyntaxKind.StarAssign, SyntaxKind.Star],
  [SyntaxKind.SlashAssign, SyntaxKind.Slash],
]);
const BOOLEAN: Type = { kind: 'Boolean' };
const INTEGER: Type = { kind: 'Integer' };

/** What does not go together. Only conditions and `CASE` are shown: of the others it is not proven which C/SIDE rejects (OQ-15). */
export function* typeProblems(code: Placed, types: ExpressionTypes): Generator<TypePair> {
  for (const pair of typePairs(code, types)) {
    if (pair.fits === false) {
      yield pair;
    }
  }
}

/** Every pair of types in this piece of code that has to go together. `EXIT(value)` and arguments of platform functions are not among them. */
export function* typePairs(code: Placed, types: ExpressionTypes): Generator<TypePair> {
  const waiting = [code];
  for (let place = waiting.pop(); place; place = waiting.pop()) {
    if (place.node.children) {
      yield* pairsAt(place, types);
      waiting.push(...partsOf(place).reverse());
    }
  }
}

function pairsAt(place: Placed, types: ExpressionTypes): Iterable<TypePair> {
  const { kind } = place.node;
  if (HAS_CONDITION.has(kind)) {
    return conditionPairs(place, types);
  }
  switch (kind) {
    case SyntaxKind.Assignment:
      return assignmentPairs(place, types);
    case SyntaxKind.ForStatement:
      return boundPairs(place, types);
    case SyntaxKind.CaseStatement:
      return casePairs(place, types);
    case SyntaxKind.Postfix:
      return argumentPairs(place, types);
    case SyntaxKind.Index:
      return indexPairs(place, types);
    case SyntaxKind.Comparison:
      return comparisonPairs(place, types);
    case SyntaxKind.Sum:
    case SyntaxKind.Product:
      return operatorPairs(place, types);
    case SyntaxKind.Unary:
      return negationPairs(place, types);
    default:
      return [];
  }
}

const pairOf = (code: TypeProblemCode, place: Placed, types: [Type, Type], fits: boolean | undefined): TypePair => ({
  code,
  start: place.start,
  end: endOf(place),
  types,
  fits,
});
const conversion = (code: TypeProblemCode, place: Placed, from: Type, to: Type) =>
  pairOf(code, place, [to, from], isConvertible(from, to));

/** The values in brackets or in a range. */
const valuesIn = (place: Placed) => partsOf(place).filter(({ node }) => !SEPARATORS.has(node.kind));

// ---- statements

function* conditionPairs(place: Placed, types: ExpressionTypes): Generator<TypePair> {
  const parts = partsOf(place);
  const isBehind = place.node.kind === SyntaxKind.RepeatStatement ? SyntaxKind.Until : parts[0].node.kind;
  const condition = parts[parts.findIndex(({ node }) => node.kind === isBehind) + 1];
  if (condition) {
    yield conversion('condition-not-boolean', condition, types.of(condition), BOOLEAN);
  }
}

function* assignmentPairs(place: Placed, types: ExpressionTypes): Generator<TypePair> {
  const [target, sign, value] = partsOf(place);
  if (!value) {
    return;
  }
  const [to, from] = [types.of(target), types.of(value)];
  const operator = OPERATOR_OF_ASSIGNMENT.get(sign.node.kind);
  if (operator === undefined) {
    yield conversion('impossible-assignment', place, from, to);
  } else {
    yield pairOf('impossible-operands', place, [to, from], takesOperands(operator, to, from));
  }
}

/** `FOR i := from TO to` */
function* boundPairs(place: Placed, types: ExpressionTypes): Generator<TypePair> {
  const [, counter, , from, , to] = partsOf(place);
  for (const bound of [from, to]) {
    if (bound) {
      yield conversion('impossible-assignment', bound, types.of(bound), types.of(counter));
    }
  }
}

function* casePairs(place: Placed, types: ExpressionTypes): Generator<TypePair> {
  const [, selector, ...lines] = partsOf(place);
  const type = types.of(selector);
  yield pairOf('case-on-record', selector, [type, type], type.kind ? type.kind !== 'Record' : undefined);
  for (const line of lines.filter(({ node }) => node.kind === SyntaxKind.CaseLine)) {
    const parts = partsOf(line);
    const values = parts.slice(
      0,
      parts.findIndex(({ node }) => node.kind === SyntaxKind.Colon),
    );
    yield* elementPairs(values, type, types);
  }
}

// ---- expressions

/** Values and ranges, each of which is compared with `wanted` (TYP-051). */
function* elementPairs(places: Placed[], wanted: Type, types: ExpressionTypes): Generator<TypePair> {
  for (const place of places) {
    if (place.node.kind === SyntaxKind.Range) {
      yield* elementPairs(valuesIn(place), wanted, types);
    } else if (!SEPARATORS.has(place.node.kind)) {
      yield conversion('impossible-operands', place, types.of(place), wanted);
    }
  }
}

/** `a = b = c` compares the first result with `c` (EXP-011). */
function* comparisonPairs(place: Placed, types: ExpressionTypes): Generator<TypePair> {
  const [first, ...rest] = partsOf(place);
  let left = types.of(first);
  for (let i = 0; i + 1 < rest.length; i += 2) {
    const right = rest[i + 1];
    if (right.node.kind === SyntaxKind.Set) {
      yield* elementPairs(valuesIn(right), left, types);
    } else {
      yield conversion('impossible-operands', right, types.of(right), left);
    }
    left = BOOLEAN;
  }
}

function* operatorPairs(place: Placed, types: ExpressionTypes): Generator<TypePair> {
  const [first, ...rest] = partsOf(place);
  let left = types.of(first);
  let before = first;
  for (let i = 0; i + 1 < rest.length; i += 2) {
    const operator = rest[i].node.kind;
    const operand = rest[i + 1];
    const right = types.of(operand);
    if (LOGICAL.has(operator)) {
      yield conversion('impossible-operands', before, left, BOOLEAN);
      yield conversion('impossible-operands', operand, right, BOOLEAN);
    } else {
      yield pairOf('impossible-operands', operand, [left, right], takesOperands(operator, left, right));
    }
    left = resultOfOperator(operator, left, right);
    before = operand;
  }
}

function* negationPairs(place: Placed, types: ExpressionTypes): Generator<TypePair> {
  const parts = partsOf(place);
  const operand = parts.at(-1);
  if (operand && parts.at(-2)?.node.kind === SyntaxKind.Not) {
    yield conversion('impossible-operands', operand, types.of(operand), BOOLEAN);
  }
}

function* indexPairs(place: Placed, types: ExpressionTypes): Generator<TypePair> {
  for (const index of valuesIn(place)) {
    yield conversion('impossible-argument', index, types.of(index), INTEGER);
  }
}

/** Of calls of the user's functions: for those of the platform, the help is not exact enough. */
function* argumentPairs(place: Placed, types: ExpressionTypes): Generator<TypePair> {
  const parts = partsOf(place);
  const position = parts.findIndex(({ node }) => node.kind === SyntaxKind.Arguments);
  const meaning = position > 0 ? types.certain(parts[position - 1])?.meaning : undefined;
  if (meaning?.is !== 'function') {
    return;
  }
  for (const [i, argument] of valuesIn(parts[position]).entries()) {
    const parameter = typeOf(meaning.function.parameters[i]?.type ?? '');
    yield conversion('impossible-argument', argument, types.of(argument), parameter);
  }
}
