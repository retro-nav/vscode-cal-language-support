import {
  type CalDocument,
  type Completion,
  type ObjectDeclaration,
  foldCase,
  asWrittenInCode,
  newLocal,
  typeWord,
  variableName,
} from '@cal/core';
import type { Entry, EntryList } from './completion-entry.ts';
import { MIN_LETTERS, RANK, VARIABLE_OBJECTS, cutToBest, knownObjects, rankOf } from './completion-match.ts';
import type { Index } from '../workspace/index.ts';

const MAX_UNDECLARED = 50;

export function nameEntries(completion: Completion, index: Index): EntryList {
  const names = completion.names.map(({ name, ...bound }) => ({ name, bound }));
  const objects = completion.objects ? objectsOfType(completion.objects, index) : [];
  const words = completion.words.map((name) => ({ name }));
  return cutToBest([...names, ...objects, ...words], foldCase(completion.typed));
}

/** Of objects with the same name, only the first. */
function objectsOfType(type: string, index: Index): Entry[] {
  const byName = new Map<string, Entry>();
  for (const object of knownObjects(index)) {
    if (object.type !== type || !object.name) {
      continue;
    }
    const key = foldCase(object.name);
    if (!byName.has(key)) {
      byName.set(key, { name: object.name, object });
    }
  }
  return [...byName.values()];
}

/** Objects that no variable names yet, each with the variable it needs (F-CMP-6). */
export function undeclaredEntries(doc: CalDocument, completion: Completion, index: Index, offset: number): Entry[] {
  const { after, quoted, names } = completion;
  if (after !== 'nothing' || quoted || !names.length || completion.typed.length < MIN_LETTERS) {
    return [];
  }
  const declare = newLocal(doc, offset);
  if (!declare) {
    return [];
  }
  const typed = foldCase(completion.typed);
  const taken = new Set(names.map(({ name }) => foldCase(name)));
  const isTaken = (name: string) => taken.has(foldCase(name)) || asWrittenInCode(name) !== name;
  const seen = declaredTypes(completion);
  const found: { entry: Entry; rank: number }[] = [];
  for (const object of knownObjects(index)) {
    const type = `${typeWord(object)} ${object.id}`;
    if (!VARIABLE_OBJECTS.has(object.type) || seen.has(type)) {
      continue;
    }
    const rank = rankOf(lettersOf(object), typed);
    if (rank === RANK.other) {
      continue;
    }
    seen.add(type);
    if (needsQuotes(object)) {
      continue;
    }
    const name = variableName(object.name, isTaken);
    found.push({
      entry: {
        name,
        object,
        insert: name,
        detail: ` : ${type}`,
        description: 'new variable',
        also: declare(name, type),
      },
      rank,
    });
  }
  return found
    .sort((a, b) => a.rank - b.rank || a.entry.name.length - b.entry.name.length)
    .slice(0, MAX_UNDECLARED)
    .map(({ entry }) => entry);
}

function declaredTypes({ names }: Completion): Set<string> {
  const types = new Set<string>();
  for (const { meaning } of names) {
    if (meaning.is === 'variable' && meaning.variable.scope !== 'system') {
      types.add(`${meaning.variable.type.kind} ${meaning.variable.type.id}`);
    }
  }
  return types;
}

const lettersOf = ({ name }: ObjectDeclaration) => foldCase(name.replace(/[^\p{L}\p{N}]+/gu, ''));

/** Letters outside a–z would need quotes, whatever number follows; such a name is the author's own business. */
const needsQuotes = ({ name }: ObjectDeclaration) => /\W/.test(variableName(name, () => false));
