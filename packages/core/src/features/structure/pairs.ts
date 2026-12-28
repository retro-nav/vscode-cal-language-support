import type { CalDocument } from '../../document/document.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import { type Placed, childrenOf } from '../../document/tree.ts';

const WORDS = new Set<number>([
  SyntaxKind.Begin,
  SyntaxKind.End,
  SyntaxKind.If,
  SyntaxKind.Then,
  SyntaxKind.Else,
  SyntaxKind.Case,
  SyntaxKind.Of,
  SyntaxKind.For,
  SyntaxKind.To,
  SyntaxKind.DownTo,
  SyntaxKind.Do,
  SyntaxKind.ForEach,
  SyntaxKind.In,
  SyntaxKind.While,
  SyntaxKind.With,
  SyntaxKind.Repeat,
  SyntaxKind.Until,
]);
const LOOPS = new Set<number>([
  SyntaxKind.ForStatement,
  SyntaxKind.ForEachStatement,
  SyntaxKind.WhileStatement,
  SyntaxKind.RepeatStatement,
]);
const STATEMENTS = new Set<number>([
  ...LOOPS,
  SyntaxKind.Block,
  SyntaxKind.IfStatement,
  SyntaxKind.CaseStatement,
  SyntaxKind.WithStatement,
]);
const ROUTINES = new Set<number>([SyntaxKind.Function, SyntaxKind.EventHandler, SyntaxKind.TriggerBody]);

/**
 * The words that belong to the one at this place: `BEGIN` and `END`, a loop and its `BREAK`s, a function and its `EXIT`s (F-NAV-5).
 * Undefined for anything else.
 */
export function matchingWords(doc: CalDocument, offset: number): Placed[] | undefined {
  const path = doc.pathAt(offset);
  const word = path.pop();
  const parent = path.pop();
  if (!word || !parent) {
    return undefined;
  }
  const { kind } = word.node;
  if (parent.node.kind === SyntaxKind.BreakStatement) {
    return kind === SyntaxKind.Ident ? wordsAround(path, LOOPS, statementWords, word) : undefined;
  }
  if (kind === SyntaxKind.Exit) {
    return wordsAround(path, ROUTINES, routineWords, word);
  }
  if (kind === SyntaxKind.Procedure && parent.node.kind === SyntaxKind.Function) {
    return routineWords(parent);
  }
  if (!WORDS.has(kind)) {
    return undefined;
  }
  const statement = parent.node.kind === SyntaxKind.CaseElse ? path.pop() : parent;
  return statement && STATEMENTS.has(statement.node.kind) ? statementWords(statement) : undefined;
}

/** The words of the nearest node of these kinds around a word, or the word alone when it stands in none. */
function wordsAround(path: Placed[], kinds: Set<number>, wordsOf: (place: Placed) => Placed[], word: Placed): Placed[] {
  const around = path.findLast((place) => kinds.has(place.node.kind));
  return around ? wordsOf(around) : [word];
}

function routineWords(routine: Placed): Placed[] {
  return [...childrenOfKind(routine, SyntaxKind.Procedure), ...allInside(routine, SyntaxKind.Exit)];
}

function statementWords(statement: Placed): Placed[] {
  const found: Placed[] = [];
  for (const child of childrenOf(statement)) {
    if (WORDS.has(child.node.kind)) {
      found.push(child);
    } else if (child.node.kind === SyntaxKind.CaseElse) {
      found.push(...childrenOfKind(child, SyntaxKind.Else));
    }
  }
  if (LOOPS.has(statement.node.kind)) {
    found.push(...allInside(statement, SyntaxKind.BreakStatement, LOOPS));
  }
  return found;
}

const childrenOfKind = (place: Placed, kind: number) =>
  [...childrenOf(place)].filter((child) => child.node.kind === kind);

/** All of one kind in a node, but not in others of the kinds `except`. */
function allInside(place: Placed, kind: number, except?: Set<number>): Placed[] {
  const found: Placed[] = [];
  const waiting = [...childrenOf(place)].reverse();
  for (let inner = waiting.pop(); inner; inner = waiting.pop()) {
    if (inner.node.kind === kind) {
      found.push(inner);
    } else if (inner.node.children && !except?.has(inner.node.kind)) {
      waiting.push(...[...childrenOf(inner)].reverse());
    }
  }
  return found;
}
