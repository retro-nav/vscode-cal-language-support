import type { Placed } from '../../document/document.ts';
import { endOf } from '../../document/place-queries.ts';
import { type ExpressionTypes, partsOf } from '../../meaning/typing/expression-types.ts';
import { groupOf, isConvertible } from '../../platform/type-rules.ts';
import { type Type, typeOf } from '../../platform/types.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';

/** SEM-005, SEM-006, SEM-007 */
export type TypeProblemCode =
  'impossible-assignment' | 'impossible-argument' | 'impossible-operands' | 'condition-not-boolean';

/** Measured only: which of these C/SIDE rejects is not proven (OQ-15). */
export interface TypeProblem {
  code: TypeProblemCode;
  start: number;
  end: number;
  /** The types that do not go together. */
  types: Type[];
}

const HAS_CONDITION = new Set<number>([SyntaxKind.IfStatement, SyntaxKind.WhileStatement, SyntaxKind.RepeatStatement]);
const LOGICAL = new Set<number>([SyntaxKind.And, SyntaxKind.Or, SyntaxKind.Xor]);
const SEPARATORS = new Set<number>([SyntaxKind.LParen, SyntaxKind.RParen, SyntaxKind.Comma]);
const BOOLEAN: Type = { kind: 'Boolean' };

/** Everything in this piece of code whose types do not go together. */
export function* typeProblems(place: Placed, types: ExpressionTypes): Generator<TypeProblem> {
  if (!place.node.children) {
    return;
  }
  yield* problemsAt(place, types);
  for (const part of partsOf(place)) {
    yield* typeProblems(part, types);
  }
}

function* problemsAt(place: Placed, types: ExpressionTypes): Generator<TypeProblem> {
  const { kind } = place.node;
  if (HAS_CONDITION.has(kind)) {
    yield* conditionProblem(place, types);
  }
  switch (kind) {
    case SyntaxKind.Assignment:
      yield* assignmentProblem(place, types);
      break;
    case SyntaxKind.Postfix:
      yield* argumentProblems(place, types);
      break;
    case SyntaxKind.Comparison:
      yield* comparisonProblems(place, types);
      break;
    case SyntaxKind.Sum:
    case SyntaxKind.Product:
      yield* logicalProblems(place, types);
      break;
  }
}

const problem = (code: TypeProblemCode, place: Placed, types: Type[]): TypeProblem => ({
  code,
  start: place.start,
  end: endOf(place),
  types,
});

function* conditionProblem(place: Placed, types: ExpressionTypes): Generator<TypeProblem> {
  const parts = partsOf(place);
  const isBehind = place.node.kind === SyntaxKind.RepeatStatement ? SyntaxKind.Until : parts[0].node.kind;
  const condition = parts[parts.findIndex(({ node }) => node.kind === isBehind) + 1];
  const type = condition && types.of(condition);
  if (type && !isConvertible(type, BOOLEAN)) {
    yield problem('condition-not-boolean', condition, [type]);
  }
}

function* assignmentProblem(place: Placed, types: ExpressionTypes): Generator<TypeProblem> {
  const [target, operator, value] = partsOf(place);
  if (operator?.node.kind !== SyntaxKind.Assign || !value) {
    return;
  }
  const [to, from] = [types.of(target), types.of(value)];
  if (!isConvertible(from, to)) {
    yield problem('impossible-assignment', place, [to, from]);
  }
}

/** Of calls of the user's functions: for those of the platform, the help is not exact enough. */
function* argumentProblems(place: Placed, types: ExpressionTypes): Generator<TypeProblem> {
  const parts = partsOf(place);
  const position = parts.findIndex(({ node }) => node.kind === SyntaxKind.Arguments);
  const meaning = position > 0 ? types.meaningOf(parts[position - 1])?.meaning : undefined;
  if (meaning?.is !== 'function') {
    return;
  }
  const given = partsOf(parts[position]).filter(({ node }) => !SEPARATORS.has(node.kind));
  for (const [i, argument] of given.entries()) {
    const wanted = typeOf(meaning.function.parameters[i]?.type ?? '');
    const type = types.of(argument);
    if (!isConvertible(type, wanted)) {
      yield problem('impossible-argument', argument, [wanted, type]);
    }
  }
}

function* comparisonProblems(place: Placed, types: ExpressionTypes): Generator<TypeProblem> {
  const [first, operator, second] = partsOf(place);
  if (!second || operator.node.kind === SyntaxKind.In) {
    return;
  }
  const [left, right] = [types.of(first), types.of(second)];
  if (!isConvertible(left, right)) {
    yield problem('impossible-operands', place, [left, right]); // TYP-051
  }
}

/** TYP-050 */
function* logicalProblems(place: Placed, types: ExpressionTypes): Generator<TypeProblem> {
  const parts = partsOf(place);
  for (let i = 1; i + 1 < parts.length; i += 2) {
    const right = types.of(parts[i + 1]);
    if (LOGICAL.has(parts[i].node.kind) && groupOf(right) && groupOf(right) !== 'boolean') {
      yield problem('impossible-operands', parts[i + 1], [right]);
    }
  }
}
