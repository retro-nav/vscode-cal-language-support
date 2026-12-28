import type { Placed } from '../../document/document.ts';
import { endOf } from '../../document/place-queries.ts';
import type { Variable } from '../../meaning/binding/binding.ts';
import type { CodeWithNames } from '../../meaning/meanings.ts';
import { type ExpressionTypes, partsOf } from '../../meaning/typing/expression-types.ts';
import { foldCase } from '../../platform/platform.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import type { CodeProblem } from './code-problem.ts';
import { type RecordCall, isBehind, recordCalls } from './record-calls.ts';

/** SEM-066, 073, 080, 081, 082 */
export type RecordHintCode =
  | 'locked-after-reading'
  | 'commit-in-loop'
  | 'count-compared-with-zero'
  | 'calculated-in-loop'
  | 'findfirst-before-loop'
  | 'findset-without-loop';

type RecordHint = CodeProblem<RecordHintCode>;

const READING = new Set(['get', 'find', 'findfirst', 'findlast', 'findset']);

/** What works, and is slow or risky. CRONUS has all of it, so nobody sees it without asking (SEM-101). */
export function recordHints(code: CodeWithNames, types: ExpressionTypes): RecordHint[] {
  const calls = recordCalls(code.place, types);
  return [
    ...locksAfterReading(calls),
    ...commitsInLoops(calls),
    ...calculationsInLoops(calls, types),
    ...findsBeforeLoops(calls),
    ...setsWithoutLoops(calls, code, types),
    ...countsComparedWithZero(code.place, types),
  ];
}

const isSameRecord = (a: RecordCall, b: RecordCall) => a.record === b.record;

/** SEM-066: unless the record is read again behind the lock. */
function locksAfterReading(calls: RecordCall[]): RecordHint[] {
  return calls
    .filter((lock) => {
      const reads = calls.filter((call) => READING.has(call.name) && isSameRecord(call, lock));
      return (
        lock.name === 'locktable' &&
        reads.some((read) => isBehind(lock, read)) &&
        !reads.some((read) => isBehind(read, lock))
      );
    })
    .map(({ place }) => hintAt('locked-after-reading', place));
}

/** SEM-073 */
const commitsInLoops = (calls: RecordCall[]): RecordHint[] =>
  calls.filter(({ name, loop }) => name === 'commit' && loop).map(({ place }) => hintAt('commit-in-loop', place));

/** SEM-081: only for the record that the loop goes through. `SETAUTOCALCFIELDS` takes no BLOB. */
function calculationsInLoops(calls: RecordCall[], types: ExpressionTypes): RecordHint[] {
  return calls
    .filter(
      (call) =>
        call.name === 'calcfields' &&
        call.loop &&
        call.isInEveryRound &&
        call.values.every((value) => types.of(value).kind && types.of(value).kind !== 'BLOB') &&
        calls.some((next) => next.name === 'next' && next.loop === call.loop && isSameRecord(next, call)),
    )
    .map(({ place }) => hintAt('calculated-in-loop', place));
}

/** SEM-082: the last search before the loop decides. */
function findsBeforeLoops(calls: RecordCall[]): RecordHint[] {
  const found = new Set<RecordCall>();
  for (const next of calls.filter(({ name, loop }) => name === 'next' && loop)) {
    const start = next.loop?.start ?? 0;
    const search = calls.findLast(
      (call) => READING.has(call.name) && isSameRecord(call, next) && call.place.start < start,
    );
    if (search?.name === 'findfirst') {
      found.add(search);
    }
  }
  return [...found].map(({ place }) => hintAt('findfirst-before-loop', place));
}

/** SEM-082: only for a local record that no other function gets, which might read on. */
function setsWithoutLoops(calls: RecordCall[], code: CodeWithNames, types: ExpressionTypes): RecordHint[] {
  return calls
    .filter(({ name, record, values }) => {
      const variable = code.locals.get(record);
      return (
        name === 'findset' &&
        !values.length && // with arguments it also locks
        variable !== undefined &&
        !variable.byReference &&
        !calls.some((call) => call.name === 'next' && call.record === record) &&
        !isGivenAway(variable, code, types)
      );
    })
    .map(({ place }) => hintAt('findset-without-loop', place));
}

/** Does the variable stand anywhere without a dot behind it? */
const isGivenAway = (variable: Variable, { names }: CodeWithNames, types: ExpressionTypes) =>
  names.some(
    ({ meaning, end }) => meaning.is === 'variable' && meaning.variable === variable && !types.isFollowedByDot(end),
  );

/** SEM-080 */
function countsComparedWithZero(code: Placed, types: ExpressionTypes): RecordHint[] {
  const found: RecordHint[] = [];
  const waiting = [code];
  for (let place = waiting.pop(); place; place = waiting.pop()) {
    const parts = place.node.children ? partsOf(place) : [];
    if (place.node.kind === SyntaxKind.Comparison && parts.length === 3 && isCountWithZero(parts, types)) {
      found.push(hintAt('count-compared-with-zero', place));
    }
    waiting.push(...parts);
  }
  return found;
}

function isCountWithZero([left, , right]: Placed[], types: ExpressionTypes): boolean {
  const isZero = (place: Placed) => types.textOf(place) === '0';
  const other = isZero(left) ? right : undefined;
  const counted = isZero(right) ? left : other;
  const meaning = counted && types.certain(counted)?.meaning;
  return (
    meaning?.is === 'platform function' && meaning.owner === 'Record' && foldCase(meaning.function.name) === 'count'
  );
}

const hintAt = (code: RecordHintCode, place: Placed): RecordHint => ({ code, start: place.start, end: endOf(place) });
