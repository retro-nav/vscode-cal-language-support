import { isSeenWhole } from '../../../meaning/binding/call-forms.ts';
import { type CalDocument, type Placed, childrenOf } from '../../../document/document.ts';
import { endOf } from '../../../document/place-queries.ts';
import type { CodeWithNames } from '../../../meaning/meanings.ts';
import { type ExpressionTypes, partsOf } from '../../../meaning/typing/expression-types.ts';
import { foldCase } from '../../../text/fold-case.ts';
import { SyntaxKind } from '../../../syntax/kinds.ts';
import type { CodeProblem } from '../../checks/code-problem.ts';
import type { Routine } from '../../checks/routines.ts';
import { leavesAtOnce } from '../../checks/unreachable-code.ts';
import { namesInHead, routineName } from '../../structure/routine-name.ts';
import { behind } from '../../checks/statements.ts';

const NESTING = new Set<number>([
  SyntaxKind.CaseStatement,
  SyntaxKind.ForStatement,
  SyntaxKind.ForEachStatement,
  SyntaxKind.WhileStatement,
  SyntaxKind.RepeatStatement,
]);
const LOGICAL = new Set<number>([SyntaxKind.And, SyntaxKind.Or, SyntaxKind.Xor]);

/** A function or trigger that is hard to follow (SEM-110). */
export function* complexFunctions(
  doc: CalDocument,
  { routine, code, types, limit }: { routine: Routine; code: CodeWithNames; types: ExpressionTypes; limit: number },
): Generator<CodeProblem<'complex-function'>> {
  const { place, property } = routine;
  const isFunction = place.node.kind !== SyntaxKind.TriggerBody;
  const name = isFunction || !property ? routineName(doc, place) : doc.slice(childrenOf(property)[0]);
  const points = complexity(code.place, types) + (isFunction && callsItself(code, name) ? 1 : 0);
  // What is marked has to lie in the function, or a comment there could not silence it.
  const marked = (isFunction && namesInHead(place)[0]) || partsOf(code.place)[0];
  if (points > limit && marked) {
    const { start } = marked;
    yield { code: 'complex-function', start, end: endOf(marked), details: [name, `${points}`, `${limit}`] };
  }
}

const callsItself = ({ names }: CodeWithNames, name: string): boolean =>
  names.some(
    (called) =>
      called.meaning.is === 'function' &&
      called.reason !== 'member' &&
      isSeenWhole(called) &&
      foldCase(called.meaning.function.name) === foldCase(name),
  );

/** How often a reader has to stop, and how much they have to remember then. */
export function complexity(code: Placed, types: ExpressionTypes): number {
  const pointsOf = (place: Placed, depth: number): number => {
    const { kind } = place.node;
    if (kind === SyntaxKind.IfStatement) {
      return ofIf(place, depth);
    }
    const isNesting = NESTING.has(kind);
    return (isNesting ? 1 + depth : runsOfOperators(place)) + ofParts(partsOf(place), depth + (isNesting ? 1 : 0));
  };
  const ofParts = (parts: Placed[], depth: number) =>
    parts.reduce((sum, part) => sum + (part.node.children ? pointsOf(part, depth) : 0), 0);
  /** A chain of `ELSE IF` is read from top to bottom, so it is as deep as its first `IF`. */
  const ofIf = (first: Placed, depth: number): number => {
    let points = isGuard(first, types) ? 0 : 1 + depth;
    for (let place: Placed | undefined = first; place; ) {
      const otherwise = behind(place, SyntaxKind.Else);
      const next: Placed | undefined = otherwise?.node.kind === SyntaxKind.IfStatement ? otherwise : undefined;
      points += ofParts(
        partsOf(place).filter(({ start }) => start !== next?.start),
        depth + 1,
      );
      points += next ? 1 : 0;
      place = next;
    }
    return points;
  };
  return pointsOf(code, 0);
}

/** `IF x THEN EXIT;` saves the reader what follows. */
const isGuard = (place: Placed, types: ExpressionTypes): boolean =>
  !partsOf(place).some(({ node }) => node.kind === SyntaxKind.Else) &&
  leavesAtOnce(behind(place, SyntaxKind.Then), types);

/** `A AND B AND C` is one run, `A AND B OR C` has two. */
function runsOfOperators(place: Placed): number {
  if (place.node.kind !== SyntaxKind.Sum && place.node.kind !== SyntaxKind.Product) {
    return 0;
  }
  const operators = partsOf(place).flatMap(({ node }) => (LOGICAL.has(node.kind) ? [node.kind] : []));
  return operators.filter((operator, i) => operator !== operators[i - 1]).length;
}
