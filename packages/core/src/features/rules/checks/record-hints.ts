import type { Placed } from '../../../document/document.ts';
import { endOf } from '../../../document/place-queries.ts';
import type { Variable } from '../../../meaning/binding/binding.ts';
import type { CodeWithNames } from '../../../meaning/meanings.ts';
import { type ExpressionTypes, partsOf } from '../../../meaning/typing/expression-types.ts';
import { foldCase } from '../../../platform/platform.ts';
import { SyntaxKind } from '../../../syntax/kinds.ts';
import type { CodeProblem } from '../../checks/code-problem.ts';
import { type RecordCall, recordCalls } from './record-calls.ts';

/** SEM-066, 073, 077, 080, 081, 082 */
export type RecordHintCode =
  | 'locked-after-reading'
  | 'commit-in-loop'
  | 'count-compared-with-zero'
  | 'calculated-in-loop'
  | 'findfirst-before-loop'
  | 'findset-without-loop'
  | 'key-changed-in-loop';

type RecordHint = CodeProblem<RecordHintCode>;

const READING = new Set(['get', 'find', 'findfirst', 'findlast', 'findset']);

/** What works, and is slow or risky. CRONUS has nearly all of it, so nobody sees it without asking (SEM-101). */
export function recordHints(code: CodeWithNames, types: ExpressionTypes): RecordHint[] {
  const calls = recordCalls(code.place, types);
  const assignments = fieldAssignments(code.place, types);
  const ofEachRecord = [...Map.groupBy(calls, ({ record }) => record).values()];
  return [
    ...commitsInLoops(calls),
    ...ofEachRecord.flatMap((ofRecord) => [
      ...locksAfterReading(ofRecord),
      ...calculationsInLoops(ofRecord, types),
      ...findsBeforeLoops(ofRecord),
      ...keysChangedInLoops(ofRecord, assignments, types),
    ]),
    ...setsWithoutLoops(ofEachRecord, code, types),
    ...countsComparedWithZero(code.place, types),
  ];
}

// ---- the calls on one record, in the order of the text

/** SEM-066: unless the record is read again behind the lock. Nobody else changes a temporary record. */
function locksAfterReading(calls: RecordCall[]): RecordHint[] {
  const isReading = ({ name }: RecordCall) => READING.has(name);
  const first = calls.findIndex(isReading);
  const last = calls.findLastIndex(isReading);
  return calls
    .filter(({ name, isTemporary }, i) => name === 'locktable' && !isTemporary && first >= 0 && i > last)
    .map(({ place }) => hintAt('locked-after-reading', place));
}

/** SEM-073 */
const commitsInLoops = (calls: RecordCall[]): RecordHint[] =>
  calls.filter(({ name, loop }) => name === 'commit' && loop).map(({ place }) => hintAt('commit-in-loop', place));

/** SEM-081: only for the record that the loop goes through. `SETAUTOCALCFIELDS` takes no BLOB. */
function calculationsInLoops(calls: RecordCall[], types: ExpressionTypes): RecordHint[] {
  const itsLoops = new Set(calls.filter(({ name }) => name === 'next').map(({ loop }) => loop));
  const isCalculable = (value: Placed) => {
    const { kind } = types.of(value);
    return kind !== '' && kind !== 'BLOB';
  };
  return calls
    .filter(
      ({ name, loop, isInEveryRound, values }) =>
        name === 'calcfields' && loop && isInEveryRound && itsLoops.has(loop) && values.every(isCalculable),
    )
    .map(({ place }) => hintAt('calculated-in-loop', place));
}

/** SEM-082: the last search before the loop decides. */
function findsBeforeLoops(calls: RecordCall[]): RecordHint[] {
  const found = new Set<RecordCall>();
  const seen = new Set<Placed>();
  const searches: RecordCall[] = [];
  for (const call of calls) {
    const { name, loop } = call;
    if (READING.has(name)) {
      searches.push(call);
    } else if (name === 'next' && loop && !seen.has(loop)) {
      seen.add(loop);
      const search = searches.findLast(({ place }) => place.start < loop.start);
      if (search?.name === 'findfirst') {
        found.add(search);
      }
    }
  }
  return [...found].map(({ place }) => hintAt('findfirst-before-loop', place));
}

/** `Rec.Status := …` */
interface FieldAssignment {
  /** As in `RecordCall`. */
  record: string;
  field: string;
  place: Placed;
}

/** SEM-077. Who says `FINDSET(TRUE,TRUE)` has thought of it. */
function keysChangedInLoops(calls: RecordCall[], assignments: FieldAssignment[], types: ExpressionTypes): RecordHint[] {
  if (!calls.some(({ name }) => name === 'setcurrentkey')) {
    return [];
  }
  const loops = new Set(calls.filter(({ name }) => name === 'next').map(({ loop }) => loop));
  return [...loops].flatMap((loop) => {
    const before = loop ? calls.filter(({ place }) => place.start < loop.start) : [];
    const key = before.findLast(({ name }) => name === 'setcurrentkey' || name === 'reset');
    const search = before.findLast(({ name }) => READING.has(name));
    const isSaved = calls.some((call) => call.loop === loop && call.name === 'modify');
    if (!loop || key?.name !== 'setcurrentkey' || !isSaved || search?.values[1]?.node.kind === SyntaxKind.True) {
      return [];
    }
    const fields = new Set(key.values.map((value) => foldCase(types.textOf(value))));
    const isInLoop = ({ start }: Placed) => start >= loop.start && start < endOf(loop);
    return assignments
      .filter(({ record, field, place }) => record === key.record && fields.has(field) && isInLoop(place))
      .map(({ place }) => ({ ...hintAt('key-changed-in-loop', place), details: [types.textOf(place)] }));
  });
}

function fieldAssignments(code: Placed, types: ExpressionTypes): FieldAssignment[] {
  const found: FieldAssignment[] = [];
  const waiting = [code];
  for (let place = waiting.pop(); place; place = waiting.pop()) {
    const parts = place.node.children ? partsOf(place) : [];
    waiting.push(...parts);
    const [target] = parts;
    const binding = place.node.kind === SyntaxKind.Assignment ? types.certain(target) : undefined;
    if (binding?.meaning.is === 'field') {
      const path = target.node.kind === SyntaxKind.Postfix ? partsOf(target) : [target];
      const receiver = path.slice(0, -1).map((part) => types.textOf(part));
      const field = foldCase(types.textOf(path[path.length - 1]).replace(/^\s*\.\s*/, ''));
      found.push({ record: foldCase(receiver.join('') || (binding.through ?? '')), field, place: target });
    }
  }
  return found;
}

// ---- the whole function

/** SEM-082: only for a local record that no other function gets, which might read on. */
function setsWithoutLoops(ofEachRecord: RecordCall[][], code: CodeWithNames, types: ExpressionTypes): RecordHint[] {
  const givenAway = variablesWithoutDot(code, types);
  return ofEachRecord
    .filter((calls) => {
      const variable = code.locals.get(calls[0].record);
      const isOwn = variable && !variable.byReference && !givenAway.has(variable);
      return isOwn && !calls.some(({ name }) => name === 'next');
    })
    .flat()
    .filter(({ name, values }) => name === 'findset' && !values.length) // with arguments it also locks
    .map(({ place }) => hintAt('findset-without-loop', place));
}

/** Those that stand somewhere as a whole. */
function variablesWithoutDot({ names }: CodeWithNames, types: ExpressionTypes): Set<Variable> {
  const found = new Set<Variable>();
  for (const { meaning, end } of names) {
    if (meaning.is === 'variable' && !types.isFollowedByDot(end)) {
      found.add(meaning.variable);
    }
  }
  return found;
}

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
