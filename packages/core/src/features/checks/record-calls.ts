import type { Placed } from '../../document/document.ts';
import { endOf } from '../../document/place-queries.ts';
import type { Binding } from '../../meaning/binding/binding.ts';
import { type ExpressionTypes, partsOf, valuesIn } from '../../meaning/typing/expression-types.ts';
import { foldCase } from '../../platform/platform.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';

/** A call of the platform on a record, or of `COMMIT`. */
export interface RecordCall {
  /** In small letters. */
  name: string;
  /** Which record, as it is written, in small letters; empty for the one that needs no name. */
  record: string;
  place: Placed;
  values: Placed[];
  /** The innermost loop around it. */
  loop?: Placed;
  /** It runs in every round of the loop: no `IF` and no `CASE` stands between them. */
  isInEveryRound: boolean;
}

interface Surroundings {
  loop?: Placed;
  isInEveryRound: boolean;
}

const LOOPS = new Set<number>([
  SyntaxKind.RepeatStatement,
  SyntaxKind.WhileStatement,
  SyntaxKind.ForStatement,
  SyntaxKind.ForEachStatement,
]);
const CHOICES = new Set<number>([SyntaxKind.IfStatement, SyntaxKind.CaseStatement]);
const OF_THE_DATABASE = 'commit';

/** The calls in the order in which they are written. */
export function recordCalls(code: Placed, types: ExpressionTypes): RecordCall[] {
  const calls: RecordCall[] = [];
  const read = (place: Placed, around: Surroundings) => {
    const call = place.node.children || place.node.kind === SyntaxKind.Ident ? callAt(place, types) : undefined;
    if (call) {
      calls.push({ ...call, ...around });
    }
    for (const part of place.node.children ? partsOf(place) : []) {
      // The name in `Rec.NEXT` and in `NEXT(1)` was read together with what stands around it.
      if (!call || part.node.kind === SyntaxKind.Arguments) {
        read(part, inside(place, around));
      }
    }
  };
  read(code, { isInEveryRound: false });
  return calls;
}

function inside(place: Placed, around: Surroundings): Surroundings {
  if (LOOPS.has(place.node.kind)) {
    return { loop: place, isInEveryRound: true };
  }
  return CHOICES.has(place.node.kind) ? { ...around, isInEveryRound: false } : around;
}

function callAt(place: Placed, types: ExpressionTypes): Omit<RecordCall, keyof Surroundings> | undefined {
  const parts = place.node.kind === SyntaxKind.Postfix ? partsOf(place) : [place];
  const last = parts[parts.length - 1];
  const isWithArguments = last.node.kind === SyntaxKind.Arguments;
  const path = isWithArguments ? parts.slice(0, -1) : parts;
  const named = path[path.length - 1];
  const binding = named && types.certain(named);
  if (!binding || !isOnRecord(binding)) {
    return undefined;
  }
  return {
    name: foldCase(binding.meaning.function.name),
    record: foldCase(
      path
        .slice(0, -1)
        .map((part) => types.textOf(part))
        .join('') ||
        (binding.through ?? ''),
    ),
    place,
    values: isWithArguments ? valuesIn(last) : [],
  };
}

type OfPlatform = Binding & { meaning: Extract<Binding['meaning'], { is: 'platform function' }> };

const isOnRecord = (binding: Binding): binding is OfPlatform =>
  binding.meaning.is === 'platform function' &&
  (binding.meaning.owner === 'Record' || foldCase(binding.meaning.function.name) === OF_THE_DATABASE);

export const isBehind = (call: RecordCall, other: RecordCall) => call.place.start >= endOf(other.place);
