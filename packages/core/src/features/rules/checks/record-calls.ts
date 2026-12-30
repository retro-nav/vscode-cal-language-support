import type { Placed } from '../../../document/document.ts';
import type { ObjectDeclaration } from '../../../declarations/declarations.ts';
import { unquoted } from '../../../declarations/names.ts';
import { isName } from '../../../document/place-queries.ts';
import type { Binding, Variable } from '../../../meaning/binding/binding.ts';
import { type ExpressionTypes, partsOf, valuesIn } from '../../../meaning/typing/expression-types.ts';
import { foldCase } from '../../../platform/platform.ts';
import { SyntaxKind } from '../../../syntax/kinds.ts';

/** A call of the platform on a record, or of `COMMIT`. */
export interface RecordCall {
  /** In small letters. */
  name: string;
  /** Which record, as it is written, in small letters; empty for the one that needs no name. */
  record: string;
  isTemporary: boolean;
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
    const call = recordCallAt(place, types);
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

export interface KnownTables {
  /** Undefined unless everything about it is known. */
  table(id: number): ObjectDeclaration | undefined;
}

/**
 * Is this record certainly one of the database? A parameter by reference may be temporary (OBJ-016), and so may the record
 * that needs no name, or one that the platform declares. Records of other systems take no part in the transaction (OBJ-018).
 */
export function databaseRecords(code: Placed, types: ExpressionTypes, known: KnownTables): (record: string) => boolean {
  const variables = new Map<string, Variable>();
  const waiting = [code];
  for (let place = waiting.pop(); place; place = waiting.pop()) {
    const meaning = isName(place) ? types.certain(place)?.meaning : undefined;
    if (meaning?.is === 'variable') {
      variables.set(spelling(types.textOf(place)), meaning.variable);
    }
    waiting.push(...(place.node.children ? partsOf(place) : []));
  }
  return (record) => {
    const variable = variables.get(spelling(record));
    const isOwn = variable?.scope === 'local' || variable?.scope === 'global';
    const table = isOwn && variable.type.id ? known.table(variable.type.id) : undefined;
    return table !== undefined && !table.isElsewhere && !variable?.type.temporary && !variable?.byReference;
  };
}

/** `"Sales Line"[2]` is an element of `Sales Line`. */
const spelling = (record: string) => foldCase(unquoted(record.replace(/\[[^\]"]*\]$/, '')));

/** Undefined when nobody knows for certain that it is one. */
export function recordCallAt(place: Placed, types: ExpressionTypes): Omit<RecordCall, keyof Surroundings> | undefined {
  if (place.node.kind !== SyntaxKind.Postfix && place.node.kind !== SyntaxKind.Ident) {
    return undefined;
  }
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
    isTemporary: !!binding.temporary,
    place,
    values: isWithArguments ? valuesIn(last) : [],
  };
}

type OfPlatform = Binding & { meaning: Extract<Binding['meaning'], { is: 'platform function' }> };

const isOnRecord = (binding: Binding): binding is OfPlatform =>
  binding.meaning.is === 'platform function' &&
  (binding.meaning.owner === 'Record' || foldCase(binding.meaning.function.name) === OF_THE_DATABASE);
