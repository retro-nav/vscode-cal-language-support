import type { Placed } from '../../document/document.ts';
import { endOf, pathTo } from '../../document/place-queries.ts';
import { type ExpressionTypes, partsOf } from '../../meaning/typing/expression-types.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import { pairsAt } from '../checks/type-problems.ts';
import type { FixContext, QuickFix } from './quick-fix.ts';

const OPERATIONS = new Set<number>([SyntaxKind.Comparison, SyntaxKind.Sum, SyntaxKind.Product]);
const LOGICAL = new Set<number>([SyntaxKind.And, SyntaxKind.Or, SyntaxKind.Xor]);
const COMPARES = new Set<number>([
  SyntaxKind.Eq,
  SyntaxKind.NotEq,
  SyntaxKind.Less,
  SyntaxKind.LessEq,
  SyntaxKind.Greater,
  SyntaxKind.GreaterEq,
  SyntaxKind.In,
]);

/**
 * `a = 1 AND b = 2` means `a = (1 AND b) = 2` (EXP-001). Puts each comparison in parentheses, where the types show that the operators
 * cannot go together as they are written, and do so afterwards.
 */
export function operatorParentheses(context: FixContext, offset: number): QuickFix | undefined {
  const comparison = comparisonAt(pathTo(context.doc, offset + 1));
  const routine = comparison && context.routineAt(offset);
  if (!routine || comparison.node.hasProblem) {
    return undefined;
  }
  const conditions = splitAtLogicalOperators(comparison);
  if (conditions.length < 2) {
    return undefined;
  }
  const types = context.typesIn(routine);
  const wrong = operationsIn(comparison).flatMap((operation) =>
    [...pairsAt(operation, types)].filter(({ fits }) => fits === false),
  );
  if (!wrong.length || !conditions.every((condition) => isBoolean(condition, types))) {
    return undefined;
  }
  const edits = conditions.filter(hasComparison).flatMap((condition) => {
    const start = condition[0].start;
    const end = endOf(condition[condition.length - 1]);
    return [
      { start, end: start, text: '(' },
      { start: end, end, text: ')' },
    ];
  });
  return context.isRepairedBy(edits, offset, { code: 'impossible-operands', fewer: wrong.length })
    ? { title: 'Put each comparison in parentheses', edits, isPreferred: true }
    : undefined;
}

/** The innermost one, with all operators around it that no parentheses separate from it. */
function comparisonAt(path: Placed[]): Placed | undefined {
  let index = path.findLastIndex(({ node }) => node.kind === SyntaxKind.Comparison);
  while (index > 0 && OPERATIONS.has(path[index - 1].node.kind)) {
    index--;
  }
  return path[index];
}

function operationsIn(expression: Placed): Placed[] {
  const inside = partsOf(expression).filter(({ node }) => OPERATIONS.has(node.kind));
  return [expression, ...inside.flatMap(operationsIn)];
}

/** What stands between the `AND` and `OR` of an expression, as somebody reads it who does not know their precedence. */
function splitAtLogicalOperators(expression: Placed): Placed[][] {
  const conditions: Placed[][] = [[]];
  for (const part of operandsAndOperators(expression)) {
    if (LOGICAL.has(part.node.kind)) {
      conditions.push([]);
    } else {
      conditions[conditions.length - 1].push(part);
    }
  }
  return conditions;
}

function* operandsAndOperators(place: Placed): Generator<Placed> {
  for (const part of partsOf(place)) {
    if (OPERATIONS.has(part.node.kind)) {
      yield* operandsAndOperators(part);
    } else {
      yield part;
    }
  }
}

const hasComparison = (condition: Placed[]) => condition.some(({ node }) => COMPARES.has(node.kind));

/** `NOT a = 1` is left alone: nobody can tell what was meant. */
function isBoolean(condition: Placed[], types: ExpressionTypes): boolean {
  if (condition.length === 1) {
    return types.of(condition[0]).kind === 'Boolean';
  }
  const comparisons = condition.filter(({ node }) => COMPARES.has(node.kind)).length;
  return comparisons === 1 && condition[0].node.kind !== SyntaxKind.Unary;
}
