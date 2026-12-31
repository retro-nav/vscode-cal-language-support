import type { Binding } from './binding/binding.ts';
import { identifier } from '../declarations/names.ts';
import { foldCase } from '../text/fold-case.ts';

export type RecordAction = 'insert' | 'modify' | 'rename' | 'delete' | 'read';

/** Functions of a record that reach its table, and what they do there (F-NAV-11). `NEXT` only goes on with what `FIND` began. */
export const RECORD_CALLS: ReadonlyMap<string, RecordAction> = new Map([
  ['INSERT', 'insert'],
  ['MODIFY', 'modify'],
  ['MODIFYALL', 'modify'],
  ['RENAME', 'rename'],
  ['DELETE', 'delete'],
  ['DELETEALL', 'delete'],
  ['GET', 'read'],
  ['FIND', 'read'],
  ['FINDFIRST', 'read'],
  ['FINDLAST', 'read'],
  ['FINDSET', 'read'],
  ['ISEMPTY', 'read'],
  ['COUNT', 'read'],
  ['COUNTAPPROX', 'read'],
  ['CALCSUMS', 'read'],
]);

const CALLS_ON = 'calls on table ';

/** What `uses` looks for when all calls on one table are wanted, and the words that stand there. */
export const callsOn = (table: number) => ({
  identity: `${CALLS_ON}${table}`,
  words: [...RECORD_CALLS.keys()].map(foldCase),
});

/** Does a name mean what `wanted` stands for: an identity, one of several, or what `callsOn` gives? */
export function meansWanted(wanted: unknown): (binding: Binding) => boolean {
  if (wanted instanceof Set) {
    return (binding) => wanted.has(identity(binding));
  }
  if (typeof wanted !== 'string' || !wanted.startsWith(CALLS_ON)) {
    return (binding) => identity(binding) === wanted;
  }
  const table = Number(wanted.slice(CALLS_ON.length));
  return ({ meaning }) =>
    meaning.is === 'platform function' && meaning.table === table && RECORD_CALLS.has(meaning.function.name);
}

/** Equal for two names of the same thing, also in two files; undefined for what is not known. Only what the platform adds to one piece of code has no text. */
export function identity({ meaning, type }: Pick<Binding, 'meaning' | 'type'>): unknown {
  switch (meaning.is) {
    case 'variable':
      return meaning.variable.at < 0 ? meaning.variable : `variable ${meaning.variable.at}`;
    case 'field':
      return `field ${meaning.table.id} ${meaning.field.id}`;
    case 'function':
      return `function ${meaning.object.type} ${meaning.object.id} ${foldCase(meaning.function.name)}`;
    case 'platform function':
      return `platform ${meaning.function.form} ${meaning.function.owners.join()} ${meaning.function.name}`;
    case 'trigger event':
      return `event ${meaning.type} ${meaning.id} ${meaning.event.name}`;
    case 'option': {
      const owner = meaning.of && identity({ meaning: meaning.of, type });
      return typeof owner === 'string'
        ? `option ${meaning.ordinal} of ${owner}`
        : `option ${meaning.ordinal} ${type.options?.join()}`;
    }
    case 'object':
      return `object ${meaning.type} ${meaning.id ?? foldCase(meaning.name)}`;
    case 'column':
      return meaning.object ? `column ${meaning.object.id} ${foldCase(meaning.name)}` : `column ${meaning.at}`;
    case 'control':
      return `control ${meaning.at}`;
    case 'word':
    case 'unknown':
    case 'no member':
      return undefined;
  }
}

/** Can other files name it? */
export function isShared({ meaning, type }: Pick<Binding, 'meaning' | 'type'>): boolean {
  switch (meaning.is) {
    case 'variable':
    case 'control':
      return false;
    case 'column':
      return meaning.object !== undefined;
    case 'function':
      return !meaning.function.local || meaning.function.publishes !== undefined; // subscribers may name a local publisher
    case 'option':
      return meaning.of ? isShared({ meaning: meaning.of, type }) : true;
    default:
      return true;
  }
}

/** One of these stands wherever the thing is named. */
export function spellings({ meaning }: Pick<Binding, 'meaning'>): string[] {
  switch (meaning.is) {
    case 'variable':
      return [foldCase(meaning.variable.name), foldCase(identifier(meaning.variable.name))]; // OBJ-053
    case 'field':
      return [foldCase(meaning.field.name), `field${meaning.field.id}`]; // PRP-004
    case 'function':
    case 'platform function':
      return [foldCase(meaning.function.name)];
    case 'trigger event':
      return [foldCase(meaning.event.name)];
    case 'object': {
      const name = foldCase(meaning.object?.name || meaning.name);
      return meaning.id === undefined ? [name] : [name, String(meaning.id)];
    }
    case 'option':
      return [foldCase(meaning.name.trim())];
    case 'column':
    case 'control':
      return [foldCase(meaning.name)];
    case 'word':
    case 'unknown':
    case 'no member':
      return [];
  }
}
