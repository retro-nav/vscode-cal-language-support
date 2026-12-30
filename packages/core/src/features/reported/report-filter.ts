import type { CalDocument, Placed } from '../../document/document.ts';
import { covers } from '../../document/place-queries.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import type { CodeProblem } from '../checks/code-problem.ts';
import { type Routine, type Routines, withNext } from '../checks/routines.ts';
import { canBeSilenced, silencingsIn } from './silencing.ts';

type PlaceWithNext = Pick<Routine, 'place' | 'next'>;

/** What is true for every problem of one function or trigger. */
interface RoutineFacts {
  /** By a comment that says why. */
  silenced: ReadonlySet<string>;
  /** What was really found and left out. */
  needed: Set<string>;
  syntaxErrors: number[];
}

/** Whether something is used depends on the whole function, and on what is left of it behind an `END` too many. */
const UNUSED = new Set<string>(['unused-variable', 'unused-parameter']);

/** Whether these are found depends on every name in the object. */
const OF_WHOLE_OBJECT = new Set<string>(['unused-local-function']);

/** Leaves out what a comment silences and what a syntax error may have caused. A function can have thousands of problems, so nothing is read twice. */
export class ReportFilter {
  private readonly doc: CalDocument;
  private readonly routines: Routines;
  private readonly syntaxErrors: number[];
  private readonly facts = new Map<Routine, RoutineFacts>();
  private readonly doubtful = new Set<Routine>();
  /** Objects with something in doubt, wherever it stands in them. */
  private readonly doubtfulObjects = new Set<Placed>();
  private readonly children = new Map<Placed, PlaceWithNext[]>();

  constructor(doc: CalDocument, routines: Routines) {
    this.doc = doc;
    this.routines = routines;
    this.syntaxErrors = doc.problems().map(({ start }) => start);
  }

  accepts(problem: CodeProblem): boolean {
    const routine = this.routines.around(problem.start);
    if (!routine) {
      return true;
    }
    const { silenced, needed, syntaxErrors } = this.factsOf(routine);
    if (silenced.has(problem.code)) {
      needed.add(problem.code);
      return false;
    }
    return !(syntaxErrors.length && this.isDoubtful(problem, routine, syntaxErrors));
  }

  /** Something in the routine around this place is not known, so a check may have been silent for that reason. */
  doubt(offset: number) {
    const routine = this.routines.around(offset);
    if (routine) {
      this.doubtful.add(routine);
    }
    const object = this.routines.objectAround(offset);
    if (object) {
      this.doubtfulObjects.add(object);
    }
  }

  /** What was silenced and never found, once every problem was asked for; nothing where that proves nothing (SEM-100). */
  *unneededIn(routine: Routine): Generator<{ place: Placed; codes: string[] }> {
    if (routine.object.node.hasProblem || this.doubtful.has(routine)) {
      return;
    }
    const needed = this.facts.get(routine)?.needed;
    const isOpen = (code: string) => OF_WHOLE_OBJECT.has(code) && this.doubtfulObjects.has(routine.object);
    for (const { place, codes, hasReason } of silencingsIn(this.doc, routine.place)) {
      if (hasReason) {
        yield { place, codes: codes.filter((code) => !needed?.has(code) && !isOpen(code)) };
      }
    }
  }

  private factsOf(routine: Routine): RoutineFacts {
    const known = this.facts.get(routine);
    if (known) {
      return known;
    }
    const silencings = [...silencingsIn(this.doc, routine.place)].filter(({ hasReason }) => hasReason);
    const facts: RoutineFacts = {
      needed: new Set(),
      silenced: new Set(silencings.flatMap(({ codes }) => codes.filter(canBeSilenced))),
      syntaxErrors: this.syntaxErrors.filter((at) => at >= routine.place.start && at <= routine.next),
    };
    this.facts.set(routine, facts);
    return facts;
  }

  private isDoubtful({ code, start }: CodeProblem, routine: Routine, syntaxErrors: number[]): boolean {
    if (UNUSED.has(code)) {
      return true;
    }
    const statement = this.statementAround(routine, start);
    return !!statement && syntaxErrors.some((at) => at >= statement.place.start && at <= statement.next);
  }

  /**
   * The innermost statement around a place, up to what follows it; nothing outside of statements. What the parser could not read of a
   * statement stands behind it, so an error there counts as well: one mistake gives one error (F-DIA-1).
   */
  private statementAround(routine: Routine, offset: number): PlaceWithNext | undefined {
    let found: PlaceWithNext | undefined;
    let inner: PlaceWithNext | undefined = routine;
    while (inner) {
      const { kind } = inner.place.node;
      if (kind > SyntaxKind.Block && kind <= SyntaxKind.Call && kind !== SyntaxKind.CaseLine) {
        found = inner;
      }
      inner = childAt(this.childrenOf(inner), offset);
    }
    return found;
  }

  private childrenOf({ place, next }: PlaceWithNext): PlaceWithNext[] {
    const known = this.children.get(place);
    if (known) {
      return known;
    }
    const children = withNext(place, next);
    this.children.set(place, children);
    return children;
  }
}

function childAt(children: PlaceWithNext[], offset: number): PlaceWithNext | undefined {
  let low = 0;
  let high = children.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (children[middle].place.start <= offset) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  let at = low - 1;
  while (at > 0 && !children[at].place.node.width) {
    at--; // something missing, which takes no room
  }
  return at >= 0 && covers(children[at].place, offset) ? children[at] : undefined;
}
