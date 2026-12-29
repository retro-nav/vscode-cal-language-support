import type { CalDocument, Placed } from '../../document/document.ts';
import { endOf, pathTo } from '../../document/place-queries.ts';
import type { Meanings } from '../../meaning/meanings.ts';
import { type ExpressionTypes, partsOf } from '../../meaning/typing/expression-types.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import { typePairs } from '../checks/type-problems.ts';
import { type QuickFix, typesAround } from './quick-fix.ts';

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
 * `a = 1 AND b = 2` means `a = (1 AND b) = 2` (EXP-001). Puts each comparison in parentheses, where the types prove
 * that it cannot have been meant as it is written, and that it goes together afterwards.
 */
export function operatorParentheses(doc: CalDocument, meanings: Meanings, offset: number): QuickFix | undefined {
  const comparison = pathTo(doc, offset + 1).find(({ node }) => node.kind === SyntaxKind.Comparison);
  const types = comparison && typesAround(doc, meanings, offset);
  if (!types || comparison.node.hasProblem) {
    return undefined;
  }
  const conditions = splitAtLogicalOperators(comparison);
  const isWrong = [...typePairs(comparison, types)].some(({ fits }) => fits === false);
  if (conditions.length < 2 || !isWrong || !conditions.every((condition) => isBoolean(condition, types))) {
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
  return { title: 'Put each comparison in parentheses', edits, isPreferred: true };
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
