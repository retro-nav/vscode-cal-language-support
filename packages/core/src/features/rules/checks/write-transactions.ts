import type { Placed } from '../../../document/document.ts';
import { endOf, isName } from '../../../document/place-queries.ts';
import type { Meaning } from '../../../meaning/binding/binding.ts';
import type { CodeWithNames } from '../../../meaning/meanings.ts';
import { type ExpressionTypes, partsOf, valuesIn } from '../../../meaning/typing/expression-types.ts';
import { foldCase } from '../../../text/fold-case.ts';
import { SyntaxKind } from '../../../syntax/kinds.ts';
import type { CodeProblem } from '../../checks/code-problem.ts';
import { leavesAtOnce } from '../../checks/unreachable-code.ts';
import { type KnownTables, databaseRecords, recordCallAt, recordCalls } from './record-calls.ts';
import { behind, isStatement } from '../../checks/statements.ts';

/** SEM-074, 075, 076 */
export type TransactionProblemCode =
  'page-in-transaction' | 'run-result-in-transaction' | 'question-in-transaction' | 'write-in-try-function';

type TransactionProblem = CodeProblem<TransactionProblemCode>;

/** As a statement of its own each of these writes a record, or stops with an error (EXP-023). */
const WRITING = new Set(['insert', 'modify', 'delete', 'rename']);
/** These lock as well, and it is not certain that they write. */
const LOCKING = new Set(['modifyall', 'deleteall', 'locktable']);
const ASKING = new Set(['confirm', 'strmenu']);
/** Without one of these there is nothing to find. */
const WAITING = new Set([...ASKING, 'run', 'runmodal']);
/** Functions of the platform that run other code, which may end the transaction. */
const RUNNING = /^(?:run|runmodal|validate|import|export|execute|saveas.*)$/;
const FORBIDDEN_WHEN_TRYING = new Set([...WRITING, 'modifyall', 'deleteall', 'addlink', 'deletelink', 'deletelinks']);

/** What has certainly happened since the last `COMMIT`, on every way that leads here. */
interface Transaction {
  hasWritten: boolean;
  hasLocked: boolean;
}
/** Nobody knows of anything. */
const NOTHING: Transaction = { hasWritten: false, hasLocked: false };
/** `undefined`: no way leads here. */
type State = Transaction | undefined;

/** Dialogs while other users wait, and those that a write transaction forbids. */
export function transactionProblems(
  { place: code, names }: CodeWithNames,
  types: ExpressionTypes,
  known: KnownTables,
): TransactionProblem[] {
  if (
    !names.some(({ meaning }) => meaning.is === 'platform function' && WAITING.has(foldCase(meaning.function.name)))
  ) {
    return [];
  }
  const follower = new TransactionFollower(types, databaseRecords(code, types, known));
  follower.follow(code, NOTHING);
  return follower.found;
}

/** SEM-075: only what stands in the function itself. */
export function writesWhenTrying(code: Placed, types: ExpressionTypes, known: KnownTables): TransactionProblem[] {
  const isInDatabase = databaseRecords(code, types, known);
  return recordCalls(code, types)
    .filter(({ name, record }) => FORBIDDEN_WHEN_TRYING.has(name) && isInDatabase(record))
    .map(({ place, name }) => problemAt('write-in-try-function', place, [name.toUpperCase()]));
}

class TransactionFollower {
  readonly found: TransactionProblem[] = [];
  private readonly types: ExpressionTypes;
  private readonly isInDatabase: (record: string) => boolean;
  /** Of each loop around this place: how things stand where a `BREAK` leaves it. */
  private readonly breaks: State[][] = [];

  constructor(types: ExpressionTypes, isInDatabase: (record: string) => boolean) {
    this.types = types;
    this.isInDatabase = isInDatabase;
  }

  /** How things stand behind a statement. */
  follow(place: Placed | undefined, before: State): State {
    if (!place || !before) {
      return before;
    }
    if (place.node.hasProblem) {
      return NOTHING;
    }
    switch (place.node.kind) {
      case SyntaxKind.IfStatement: {
        const decided = this.read(place, before);
        return together([
          this.follow(behind(place, SyntaxKind.Then), decided),
          this.follow(behind(place, SyntaxKind.Else), decided),
        ]);
      }
      case SyntaxKind.CaseStatement:
        return this.case(place, before);
      case SyntaxKind.RepeatStatement:
        return this.loop(() => this.read(place, this.list(place, before)));
      case SyntaxKind.WhileStatement:
      case SyntaxKind.ForStatement:
      case SyntaxKind.ForEachStatement: {
        const decided = this.read(place, before);
        return this.loop(() => together([decided, this.follow(behind(place, SyntaxKind.Do), decided)]));
      }
      case SyntaxKind.WithStatement:
        return this.follow(behind(place, SyntaxKind.Do), this.read(place, before));
      case SyntaxKind.AssertErrorStatement:
        return NOTHING; // an error is wanted, so nobody knows what is written
      case SyntaxKind.BreakStatement:
        this.breaks.at(-1)?.push(before);
        return this.breaks.length ? undefined : before;
      case SyntaxKind.ExitStatement:
        this.read(place, before);
        return undefined;
      case SyntaxKind.Call:
        return this.call(place, before);
      case SyntaxKind.Block:
        return this.list(place, before);
      default:
        return this.read(place, before);
    }
  }

  private list(place: Placed, before: State): State {
    return partsOf(place)
      .filter(isStatement)
      .reduce((state, statement) => this.follow(statement, state), before);
  }

  private case(place: Placed, before: State): State {
    let decided = this.read(place, before);
    const parts = partsOf(place);
    const ways: State[] = [];
    for (const line of parts.filter(({ node }) => node.kind === SyntaxKind.CaseLine)) {
      decided = this.read(line, decided); // its values may be calls, and those of the lines before it came first
      ways.push(this.follow(behind(line, SyntaxKind.Colon), decided));
    }
    const otherwise = parts.find(({ node }) => node.kind === SyntaxKind.CaseElse);
    return together([...ways, otherwise ? this.list(otherwise, decided) : decided]);
  }

  private loop(follow: () => State): State {
    const left: State[] = [];
    this.breaks.push(left);
    const through = follow();
    this.breaks.pop();
    return together([through, ...left]);
  }

  private call(statement: Placed, before: Transaction): State {
    const [called] = partsOf(statement);
    if (leavesAtOnce(statement, this.types)) {
      this.read(called, before);
      return undefined;
    }
    const after = this.value(called, before, true);
    const call = recordCallAt(called, this.types);
    if (!after || !call || !this.isInDatabase(call.record)) {
      return after;
    }
    const hasWritten = after.hasWritten || WRITING.has(call.name);
    return { hasWritten, hasLocked: after.hasLocked || hasWritten || LOCKING.has(call.name) };
  }

  // ---- values

  /** The conditions and values in it, but not the statements. */
  private read(place: Placed, before: State): State {
    return partsOf(place)
      .filter((part) => !isStatement(part) && !isBranch(part))
      .reduce((state, part) => state && this.value(part, state), before);
  }

  private value(place: Placed, before: Transaction, isStatementItself = false): State {
    const isCallable = place.node.kind === SyntaxKind.Postfix || isName(place);
    if (!isCallable) {
      return place.node.children ? this.read(place, before) : before;
    }
    const parts = isName(place) ? [place] : partsOf(place);
    let state: State = before;
    for (const part of parts) {
      if (part.node.kind === SyntaxKind.Arguments || part.node.kind === SyntaxKind.Index) {
        state = this.read(part, state);
      }
    }
    for (const part of parts) {
      const isNamed = isName(part) || part.node.kind === SyntaxKind.Member;
      state = isNamed && state ? this.behindName(part, { place, state, isUsed: !isStatementItself }) : state;
    }
    return state;
  }

  private behindName(name: Placed, call: { place: Placed; state: Transaction; isUsed: boolean }): Transaction {
    const meaning = this.types.certain(name)?.meaning;
    if (meaning?.is !== 'platform function') {
      return meaning && !MAY_RUN_CODE.has(meaning.is) ? call.state : NOTHING;
    }
    const { place, state, isUsed } = call;
    const called = foldCase(meaning.function.name);
    if (state.hasWritten && this.waitsForUser(meaning, place)) {
      this.found.push(problemAt('page-in-transaction', place));
    } else if (state.hasWritten && isUsed && called === 'run' && foldCase(meaning.owner) === 'codeunit') {
      this.found.push(problemAt('run-result-in-transaction', place));
    } else if (state.hasLocked && ASKING.has(called) && !meaning.owner) {
      this.found.push(problemAt('question-in-transaction', place, [called.toUpperCase()]));
    }
    return called === 'commit' || RUNNING.test(called) ? NOTHING : state;
  }

  /** SEM-074: a report only when the call itself asks for the request page. */
  private waitsForUser({ function: { name }, owner }: PlatformFunctionMeaning, place: Placed): boolean {
    if (foldCase(name) !== 'runmodal') {
      return false;
    }
    const list = partsOf(place).at(-1);
    const [, asksFirst] = list?.node.kind === SyntaxKind.Arguments ? valuesIn(list) : [];
    return foldCase(owner) === 'page' || (foldCase(owner) === 'report' && asksFirst?.node.kind === SyntaxKind.True);
  }
}

type PlatformFunctionMeaning = Extract<Meaning, { is: 'platform function' }>;

const MAY_RUN_CODE = new Set<Meaning['is']>(['function', 'trigger event', 'unknown', 'no member']);

const isBranch = ({ node }: Placed) => node.kind === SyntaxKind.CaseLine || node.kind === SyntaxKind.CaseElse;

/** Only what is true on every way. */
function together(ways: State[]): State {
  const open = ways.filter((way) => way !== undefined);
  return open.length
    ? { hasWritten: open.every(({ hasWritten }) => hasWritten), hasLocked: open.every(({ hasLocked }) => hasLocked) }
    : undefined;
}

const problemAt = (code: TransactionProblemCode, place: Placed, details?: string[]): TransactionProblem => ({
  code,
  start: place.start,
  end: endOf(place),
  details,
});
