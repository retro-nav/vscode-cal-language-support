import type { Placed } from '../../../document/document.ts';
import { endOf } from '../../../document/place-queries.ts';
import { type ExpressionTypes, partsOf, valuesIn } from '../../../meaning/typing/expression-types.ts';
import { foldCase } from '../../../platform/platform.ts';
import { OBJECT_KINDS } from '../../../platform/types.ts';
import { SyntaxKind } from '../../../syntax/kinds.ts';
import type { CodeProblem } from '../../checks/code-problem.ts';
import { behind, isStatement } from '../../checks/unreachable-code.ts';

/** SEM-111 to 115 */
export type StyleHintCode =
  'nested-with' | 'compared-with-true' | 'needless-begin' | 'object-by-number' | 'asserterror-outside-tests';

type StyleHint = CodeProblem<StyleHintCode>;

/** What works, and is harder to read than it has to be. */
export function* styleHints(code: Placed, types: ExpressionTypes): Generator<StyleHint> {
  const waiting = [{ place: code, isInWith: false }];
  for (let next = waiting.pop(); next; next = waiting.pop()) {
    const { place, isInWith } = next;
    if (!place.node.children) {
      continue;
    }
    const isWith = place.node.kind === SyntaxKind.WithStatement;
    if (isWith && isInWith) {
      const [word, operand] = partsOf(place);
      yield { code: 'nested-with', start: word.start, end: endOf(operand ?? word) };
    }
    if (!place.node.hasProblem) {
      yield* hintsAt(place, types);
    }
    waiting.push(...partsOf(place).map((part) => ({ place: part, isInWith: isInWith || isWith })));
  }
}

function hintsAt(place: Placed, types: ExpressionTypes): StyleHint[] {
  switch (place.node.kind) {
    case SyntaxKind.AssertErrorStatement:
      return [hintAt('asserterror-outside-tests', partsOf(place)[0])];
    case SyntaxKind.Comparison:
      return comparedWithTrue(place, types);
    case SyntaxKind.Postfix:
      return objectByNumber(place, types);
    case SyntaxKind.IfStatement:
      return [SyntaxKind.Then, SyntaxKind.Else].flatMap((word) => needlessBlock(behind(place, word)));
    case SyntaxKind.WhileStatement:
    case SyntaxKind.ForStatement:
    case SyntaxKind.ForEachStatement:
    case SyntaxKind.WithStatement:
      return needlessBlock(behind(place, SyntaxKind.Do));
    case SyntaxKind.CaseLine:
      return needlessBlock(behind(place, SyntaxKind.Colon));
    default:
      return [];
  }
}

const EQUALITY = new Set<number>([SyntaxKind.Eq, SyntaxKind.NotEq]);
const isTruth = ({ node }: Placed) => node.kind === SyntaxKind.True || node.kind === SyntaxKind.False;

/** SEM-112: only of a value that is certainly a Boolean. */
function comparedWithTrue(place: Placed, types: ExpressionTypes): StyleHint[] {
  const [left, sign, right, ...more] = partsOf(place);
  if (!right || more.length || !EQUALITY.has(sign.node.kind) || isTruth(left) === isTruth(right)) {
    return [];
  }
  const [value, truth] = isTruth(left) ? [right, left] : [left, right];
  const isAsItIs = (truth.node.kind === SyntaxKind.True) === (sign.node.kind === SyntaxKind.Eq);
  return foldCase(types.of(value).kind) === 'boolean'
    ? [
        {
          ...hintAt('compared-with-true', place),
          details: [isAsItIs ? 'it can stand alone' : 'NOT in front of it says the same'],
        },
      ]
    : [];
}

/** SEM-114: `PAGE.RUN(21)`; 0 stands for the page that belongs to the record. */
function objectByNumber(place: Placed, types: ExpressionTypes): StyleHint[] {
  const parts = partsOf(place);
  const list = parts[parts.length - 1];
  const [object] = list.node.kind === SyntaxKind.Arguments ? valuesIn(list) : [];
  if (object?.node.kind !== SyntaxKind.Integer || Number(types.textOf(object)) === 0) {
    return [];
  }
  const meaning = types.certain(parts[parts.length - 2])?.meaning;
  return meaning?.is === 'platform function' &&
    meaning.function.form === 'static' &&
    OBJECT_KINDS[foldCase(meaning.owner)]
    ? [{ ...hintAt('object-by-number', object), details: [types.textOf(object), meaning.owner.toUpperCase()] }]
    : [];
}

/** SEM-113 */
function needlessBlock(block: Placed | undefined): StyleHint[] {
  const inside = block?.node.kind === SyntaxKind.Block && !block.node.hasProblem ? partsOf(block) : [];
  const statements = inside.filter(isStatement);
  return statements.length === 1 && !endsWithOpenIf(statements[0]) ? [hintAt('needless-begin', inside[0])] : [];
}

/** An `ELSE` behind it would belong to it, and not to the `IF` that it belongs to now. */
function endsWithOpenIf(statement: Placed): boolean {
  if (statement.node.kind === SyntaxKind.IfStatement) {
    const otherwise = behind(statement, SyntaxKind.Else);
    return !otherwise || endsWithOpenIf(otherwise);
  }
  const inner = behind(statement, SyntaxKind.Do);
  return inner !== undefined && endsWithOpenIf(inner);
}

const hintAt = (code: StyleHintCode, place: Placed): StyleHint => ({ code, start: place.start, end: endOf(place) });
