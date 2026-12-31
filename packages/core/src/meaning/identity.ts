import type { Binding, Variable } from './binding/binding.ts';
import type { ObjectDeclaration } from '../declarations/declarations.ts';
import type { Edit } from '../document/document.ts';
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

/** All calls on the records of one table that reach the database. */
export interface CallsOnTable {
  callsOnTable: number;
}
/** What `uses` can look for: one thing, one of several, or what `callsOn` gives. */
export type WantedMeaning = Identity | ReadonlySet<string> | CallsOnTable;

/** What `uses` looks for when all calls on one table are wanted, and the words that stand there. */
export const callsOn = (table: number) => ({
  identity: { callsOnTable: table },
  words: [...RECORD_CALLS.keys()].map(foldCase),
});

export function meansWanted(wanted: WantedMeaning): (binding: Binding) => boolean {
  if (wanted instanceof Set) {
    return (binding) => {
      const known = identity(binding);
      return typeof known === 'string' && wanted.has(known);
    };
  }
  if (typeof wanted === 'object' && 'callsOnTable' in wanted) {
    return ({ meaning }) =>
      meaning.is === 'platform function' &&
      meaning.table === wanted.callsOnTable &&
      RECORD_CALLS.has(meaning.function.name);
  }
  return (binding) => identity(binding) === wanted;
}

/** Equal for two names of the same thing, also in two files. Only what the platform adds to one piece of code has no text. */
export type Identity = string | Variable;

/** One that writes the name of an object that is not here is known by that name alone. */
export const identityOfObject = (type: string, idOrName: number | string): string =>
  `object ${type} ${typeof idOrName === 'number' ? idOrName : foldCase(idOrName)}`;
export const identityOfFunction = ({ type, id }: Pick<ObjectDeclaration, 'type' | 'id'>, name: string): string =>
  `function ${type} ${id} ${foldCase(name)}`;

/** What is declared nowhere but in its own file is known by its place there, and that moves when the text before it changes. */
const OF_ONE_PLACE = /((?:variable|control|column) )(\d+)$/;

/** The same thing in the text after the edits. */
export function movedIdentity(known: string, edits: readonly Edit[]): string {
  return known.replace(OF_ONE_PLACE, (_, kind: string, place: string) => {
    const at = Number(place);
    const shift = edits
      .filter(({ start }) => start < at)
      .reduce((sum, { start, end, text }) => sum + text.length - (end - start), 0);
    return `${kind}${at + shift}`;
  });
}

/** Undefined for what is not known. */
export function identity({ meaning, type }: Pick<Binding, 'meaning' | 'type'>): Identity | undefined {
  switch (meaning.is) {
    case 'variable':
      return meaning.variable.at < 0 ? meaning.variable : `variable ${meaning.variable.at}`;
    case 'field':
      return `field ${meaning.table.id} ${meaning.field.id}`;
    case 'function':
      return identityOfFunction(meaning.object, meaning.function.name);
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
      return identityOfObject(meaning.type, meaning.id ?? meaning.name);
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
