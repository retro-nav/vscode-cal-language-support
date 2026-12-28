import type { Location } from 'vscode-languageserver/node';
import { type Binding, type Meaning, type ObjectDeclaration, findObject, foldCase } from '@cal/core';
import { type FoundFunction, type Index, fileOf } from '../workspace/index.ts';
import { type NamedPlace, locationOf } from './location.ts';

export { uriOf } from './location.ts';
export { type Hit, search, symbolInformation, titleOf } from './symbol-search.ts';

/** A document that asks: its address, and where an offset of its text stands. */
export interface Asker {
  uri: string;
  range(start: number, end: number): Location['range'];
}

/** Where a function is that the index knows. */
export const functionLocation = (found: FoundFunction) => locationOf(found, found.function);

/** A place in the document that asks; none when `at` is negative, as nothing there declares the name. */
const locationsInAsker = (asker: Asker, { at, name }: NamedPlace): Location[] =>
  at < 0 ? [] : [{ uri: asker.uri, range: asker.range(at, at + name.length) }];

/** Where the thing behind a name is declared. Two files may have the same object: both are offered (OBJ-080). */
export function declarationLocations(meaning: Meaning, index: Index, asker: Asker): Location[] {
  const inEveryFile = (
    object: ObjectDeclaration | undefined,
    member: (object: ObjectDeclaration) => NamedPlace | undefined,
  ) => (object ? memberLocations(object, member, index, asker) : []);
  switch (meaning.is) {
    case 'variable': {
      const { at, type } = meaning.variable;
      if (at >= 0) {
        return locationsInAsker(asker, meaning.variable);
      }
      // `Rec` is written nowhere; what it stands for is.
      const table = type.kind === 'Record' && type.id !== undefined ? index.object('Table', type.id) : undefined;
      return inEveryFile(table, (object) => object);
    }
    case 'field': {
      const { id, name } = meaning.field;
      return inEveryFile(
        meaning.table,
        ({ fields }) => fields.find((field) => field.id === id) ?? byName(fields, name),
      );
    }
    case 'function':
      return inEveryFile(meaning.object, ({ functions }) => byName(functions, meaning.function.name));
    case 'object':
      return inEveryFile(meaning.object, (object) => object);
    case 'column':
      return meaning.object
        ? inEveryFile(meaning.object, ({ columns }) => byName(columns, meaning.name))
        : locationsInAsker(asker, meaning);
    case 'control':
      return locationsInAsker(asker, meaning);
    default:
      return [];
  }
}

const byName = <T extends NamedPlace>(list: T[], name: string): T | undefined =>
  list.find((member) => foldCase(member.name) === foldCase(name));

/** The same member in every file that has the object. An object that is not `packed` is that of the document that asks. */
function memberLocations(
  object: ObjectDeclaration,
  member: (object: ObjectDeclaration) => NamedPlace | undefined,
  index: Index,
  asker: Asker,
): Location[] {
  const isAskers = !object.packed;
  if (isAskers && object.at < 0) {
    return []; // of the platform
  }
  const own = isAskers ? member(object) : undefined;
  const found = own ? locationsInAsker(asker, own) : [];
  const askingFile = fileOf(asker.uri);
  for (const other of index.objects(object.type, object.id)) {
    if (isAskers && other.file === askingFile) {
      continue; // the text on the screen has said it
    }
    const place = member(other.object);
    if (place && place.at >= 0) {
      found.push(locationOf(other, place));
    }
  }
  return found;
}

/** Where the type of a name is declared: the table of a record, the page of a part (F-NAV-2). */
export function typeLocations(
  { meaning, type }: Binding,
  part: ObjectDeclaration,
  index: Index,
  asker: Asker,
): Location[] {
  const target =
    meaning.is === 'object'
      ? meaning.object
      : findObject(index, part, type.kind === 'Part' ? { ...type, kind: 'Page' } : type);
  return target
    ? declarationLocations(
        { is: 'object', type: target.type, object: target, name: target.name, id: target.id },
        index,
        asker,
      )
    : [];
}

/** The table that somebody means who asks at this name: that of the record, of the field, or of the object around it (F-NAV-11). */
export function tableMeantAt(
  name: Binding | undefined,
  part: ObjectDeclaration | undefined,
  index: Index,
): number | undefined {
  const meaning = name?.meaning;
  if (meaning?.is === 'object' && meaning.type === 'Table') {
    return meaning.id;
  }
  if (name?.type.kind === 'Record') {
    return name.type.id ?? (part && findObject(index, part, name.type)?.id);
  }
  return (meaning && tableOfMeaning(meaning)) ?? tableOfObject(part);
}

function tableOfMeaning(meaning: Meaning): number | undefined {
  switch (meaning.is) {
    case 'field':
      return meaning.table.id;
    case 'platform function':
      return meaning.table || undefined;
    case 'function':
      return meaning.object.type === 'Table' ? meaning.object.id : undefined;
    default:
      return undefined;
  }
}

const tableOfObject = (object: ObjectDeclaration | undefined) =>
  object?.type === 'Table' ? object.id : object?.table || undefined;

/** The subscribers of an event, whether it is published by a function or by the platform (F-NAV-3, DCL-046). */
export function subscribers(meaning: Meaning, index: Index): FoundFunction[] {
  if (meaning.is === 'trigger event') {
    return index.subscribers(meaning.type, meaning.id, meaning.object?.name ?? '', meaning.event.name);
  }
  return meaning.is === 'function' && meaning.function.publishes
    ? index.subscribers(meaning.object.type, meaning.object.id, meaning.object.name, meaning.function.name)
    : [];
}
