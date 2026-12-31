import type { Placed } from '../../document/document.ts';
import { partsOf } from '../../meaning/typing/expression-types.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';

const STATEMENTS = new Set<number>([
  SyntaxKind.Block,
  SyntaxKind.IfStatement,
  SyntaxKind.CaseStatement,
  SyntaxKind.ForStatement,
  SyntaxKind.ForEachStatement,
  SyntaxKind.WhileStatement,
  SyntaxKind.RepeatStatement,
  SyntaxKind.WithStatement,
  SyntaxKind.AssertErrorStatement,
  SyntaxKind.ExitStatement,
  SyntaxKind.BreakStatement,
  SyntaxKind.Assignment,
  SyntaxKind.Call,
]);

export const isStatement = ({ node }: Placed) => STATEMENTS.has(node.kind);

export const statementsOf = (place: Placed) => partsOf(place).filter(isStatement);

/** The statement behind `THEN`, `ELSE`, `DO` or a colon; none when it is empty. */
export function behind(place: Placed, word: number): Placed | undefined {
  const parts = partsOf(place);
  const at = parts.findIndex(({ node }) => node.kind === word);
  const next = at < 0 ? undefined : parts[at + 1];
  return next && isStatement(next) ? next : undefined;
}
