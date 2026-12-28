import { introducingWords, isFunctionPrefix } from './introducing-words.ts';
import type { NameLookup } from './name-lookup.ts';
import { platformFunctions, platformMethods } from '../../platform/platform.ts';
import type { Type } from '../../platform/types.ts';

/** Names that could stand at a place. They are only spellings: each is looked up like one that is written, so that both agree (Q-COR-5). */
export interface Candidates {
  names: Iterable<string>;
  /** An object whose names belong here could not be seen (RES-004). */
  unseen: boolean;
}

export const withoutOwner = (names: Iterable<string>): Candidates => ({ names, unseen: false });

export function memberCandidates(lookup: NameLookup, type: Type): Candidates {
  return { names: memberNames(lookup, type), unseen: lookup.isUnseen(type) };
}

/** In the order of RES-001. */
export function visibleCandidates(lookup: NameLookup): Candidates {
  const { implicit } = lookup.scope;
  const records = lookup.withs.map(({ type }) => type);
  if (implicit) {
    records.push(implicit);
  }
  return { names: visibleNames(lookup), unseen: records.some((type) => lookup.isUnseen(type)) };
}

/** The fields of a record, or the columns of a query, that a function takes by name (EXP-030, EXP-033). */
export function argumentCandidates(lookup: NameLookup, receiver: Type): Candidates {
  const owner = lookup.object(receiver);
  const members = receiver.kind === 'Query' ? owner?.columns : owner?.fields;
  return { names: (members ?? []).map(({ name }) => name), unseen: !owner };
}

export const functionCandidates = (word: string): Candidates =>
  withoutOwner(isFunctionPrefix(word) ? platformFunctions() : platformMethods(word, 'static'));

function* memberNames(lookup: NameLookup, type: Type): Generator<string> {
  if (type.kind === 'CurrPage') {
    yield* namesOf(lookup.scope.controls?.values() ?? []);
    yield* namesOf(lookup.scope.object.functions);
    yield* platformMethods('Page');
    return;
  }
  if (type.kind === 'Part') {
    yield 'PAGE';
    return;
  }
  const owner = lookup.object(type);
  if (owner) {
    if (type.kind === 'Record') {
      yield* namesOf(owner.fields);
    }
    yield* namesOf(owner.functions);
    yield* namesOf(owner.columns);
  }
  yield* platformMethods(type.kind);
  if (type.kind === 'TestPage') {
    yield 'FILTER';
  }
  if (type.kind === 'Codeunit') {
    yield* platformMethods('Codeunit', 'static');
  }
}

function* visibleNames(lookup: NameLookup): Generator<string> {
  const { scope } = lookup;
  for (const { type } of lookup.withs.toReversed()) {
    yield* memberNames(lookup, type);
  }
  yield* namesOf(scope.locals.values());
  if (scope.implicit) {
    yield* memberNames(lookup, scope.implicit);
  }
  yield* namesOf(scope.globals.values());
  yield* namesOf(scope.object.functions);
  yield* platformFunctions();
  yield* introducingWords();
}

function* namesOf(declared: Iterable<{ name: string }>): Generator<string> {
  for (const { name } of declared) {
    yield name;
  }
}
