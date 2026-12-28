import { type CalDocument, type Placed, childrenOf } from './document.ts';
import { K } from './kinds.ts';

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

/** The words that belong to the one at this place: `BEGIN` and `END`, a loop and its `BREAK`s, a function and its `EXIT`s (F-NAV-5). Undefined for anything else. */
export function pairs(doc: CalDocument, offset: number): Placed[] | undefined {
  const path = doc.pathAt(offset);
  const word = path.pop();
  const parent = path.pop();
  if (!word || !parent) {
    return undefined;
  }
  const { kind } = word.node;
  const around = (kinds: Set<number>) => path.findLast((p) => kinds.has(p.node.kind));
  if (parent.node.kind === K.BreakStatement) {
    const loop = around(LOOPS);
    return kind !== K.Ident ? undefined : loop ? words(loop) : [word];
  }
  if (kind === K.Exit || (kind === K.Procedure && parent.node.kind === K.Function)) {
    const routine = kind === K.Exit ? around(ROUTINES) : parent;
    return routine
      ? [...[...childrenOf(routine)].filter((p) => p.node.kind === K.Procedure), ...inside(routine, K.Exit)]
      : [word];
  }
  if (!WORDS.has(kind)) {
    return undefined;
  }
  if (STATEMENTS.has(parent.node.kind)) {
    return words(parent);
  }
  const statement = parent.node.kind === K.CaseElse ? path.pop() : undefined;
  return statement && words(statement);
}
function words(statement: Placed): Placed[] {
  const found: Placed[] = [];
  for (const p of childrenOf(statement)) {
    if (WORDS.has(p.node.kind)) {
      found.push(p);
    } else if (p.node.kind === K.CaseElse) {
      for (const c of childrenOf(p)) {
        if (c.node.kind === K.Else) {
          found.push(c);
        }
      }
    }
  }
  return LOOPS.has(statement.node.kind) ? [...found, ...inside(statement, K.BreakStatement, LOOPS)] : found;
}
/** All of one kind in a node, but not in others of these kinds. */
function inside(place: Placed, kind: number, but?: Set<number>): Placed[] {
  const found: Placed[] = [];
  const todo = [...childrenOf(place)].reverse();
  for (let p = todo.pop(); p; p = todo.pop()) {
    if (p.node.kind === kind) {
      found.push(p);
    } else if (p.node.children && !but?.has(p.node.kind)) {
      todo.push(...[...childrenOf(p)].reverse());
    }
  }
  return found;
}
