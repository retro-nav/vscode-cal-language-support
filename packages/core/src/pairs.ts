import type { CalDocument } from './document.ts';
import { K } from './kinds.ts';
import { type Placed, childrenOf } from './tree.ts';

const WORDS = new Set<number>([
  K.Begin,
  K.End,
  K.If,
  K.Then,
  K.Else,
  K.Case,
  K.Of,
  K.For,
  K.To,
  K.DownTo,
  K.Do,
  K.ForEach,
  K.In,
  K.While,
  K.With,
  K.Repeat,
  K.Until,
]);
const LOOPS = new Set<number>([K.ForStatement, K.ForEachStatement, K.WhileStatement, K.RepeatStatement]);
const STATEMENTS = new Set<number>([...LOOPS, K.Block, K.IfStatement, K.CaseStatement, K.WithStatement]);
const ROUTINES = new Set<number>([K.Function, K.EventHandler, K.TriggerBody]);

/**
 * The words that belong to the one at this place: `BEGIN` and `END`, a loop and its `BREAK`s, a function and its `EXIT`s (F-NAV-5).
 * Undefined for anything else.
 */
export function pairs(doc: CalDocument, offset: number): Placed[] | undefined {
  const path = doc.pathAt(offset);
  const word = path.pop();
  const parent = path.pop();
  if (!word || !parent) {
    return undefined;
  }
  const { kind } = word.node;
  if (parent.node.kind === K.BreakStatement) {
    return kind === K.Ident ? wordsAround(path, LOOPS, statementWords, word) : undefined;
  }
  if (kind === K.Exit) {
    return wordsAround(path, ROUTINES, routineWords, word);
  }
  if (kind === K.Procedure && parent.node.kind === K.Function) {
    return routineWords(parent);
  }
  if (!WORDS.has(kind)) {
    return undefined;
  }
  const statement = parent.node.kind === K.CaseElse ? path.pop() : parent;
  return statement && STATEMENTS.has(statement.node.kind) ? statementWords(statement) : undefined;
}

/** The words of the nearest node of these kinds around a word, or the word alone when it stands in none. */
function wordsAround(path: Placed[], kinds: Set<number>, wordsOf: (place: Placed) => Placed[], word: Placed): Placed[] {
  const around = path.findLast((place) => kinds.has(place.node.kind));
  return around ? wordsOf(around) : [word];
}

function routineWords(routine: Placed): Placed[] {
  return [...childrenOfKind(routine, K.Procedure), ...allInside(routine, K.Exit)];
}

function statementWords(statement: Placed): Placed[] {
  const found: Placed[] = [];
  for (const child of childrenOf(statement)) {
    if (WORDS.has(child.node.kind)) {
      found.push(child);
    } else if (child.node.kind === K.CaseElse) {
      found.push(...childrenOfKind(child, K.Else));
    }
  }
  if (LOOPS.has(statement.node.kind)) {
    found.push(...allInside(statement, K.BreakStatement, LOOPS));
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
