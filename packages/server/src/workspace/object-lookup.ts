import { type FunctionDeclaration, type ObjectDeclaration, foldCase, unpack } from '@cal/core';

/** An object and where it is: the path of its file, or the address of a document that has none. */
export interface Found {
  file: string;
  object: ObjectDeclaration;
}
/** A function, the object that has it, and its file. */
export interface FoundFunction extends Found {
  function: FunctionDeclaration;
}

const numberKey = (type: string, id: number) => `${foldCase(type)} ${id}`;
const nameKey = (type: string, name: string) => `${foldCase(type)} ${foldCase(name)}`;
/** A subscriber names its publisher by number or by name (DCL-041). */
const eventKey = (type: string, publisher: string, event: string) =>
  `${foldCase(type)} ${foldCase(publisher)} ${foldCase(event)}`;

const comparePaths = (a: string, b: string) => (a < b ? -1 : Number(a > b));

/** Objects by number and name, and subscribers by event. */
export class ObjectLookup {
  private readonly byFile = new Map<string, ObjectDeclaration[]>();
  private readonly byNumber = new Map<string, Found[]>();
  private readonly byName = new Map<string, Found[]>();
  private readonly byEvent = new Map<string, FoundFunction[]>();

  /** All objects with this number: two files may have the same one (OBJ-080). */
  numbered(type: string, id: number): Found[] {
    return this.byNumber.get(numberKey(type, id)) ?? [];
  }
  named(type: string, name: string): Found[] {
    return this.byName.get(nameKey(type, name)) ?? [];
  }
  subscribers(type: string, publishers: (string | number | undefined)[], event: string): FoundFunction[] {
    const found = publishers.flatMap((publisher) => this.byEvent.get(eventKey(type, `${publisher}`, event)) ?? []);
    return found.sort((a, b) => comparePaths(a.file, b.file) || a.function.at - b.function.at);
  }
  *all(): Generator<Found> {
    for (const [file, objects] of this.byFile) {
      for (const object of objects) {
        yield { file, object };
      }
    }
  }
  get count() {
    let count = 0;
    for (const objects of this.byFile.values()) {
      count += objects.length;
    }
    return count;
  }
  /** The object at a line of a file, and the function there. */
  around(file: string, line: number): { object?: ObjectDeclaration; function?: FunctionDeclaration } {
    const object = lastAbove(this.byFile.get(file) ?? [], line);
    return { object, function: object && lastAbove(object.functions, line) };
  }

  /** Puts these objects in the place of all that the file had; undefined when it holds none any more. */
  replace(file: string, objects: ObjectDeclaration[] | undefined) {
    for (const object of this.byFile.get(file) ?? []) {
      this.remove(file, object);
    }
    if (!objects) {
      this.byFile.delete(file);
      return;
    }
    this.byFile.set(file, objects);
    for (const object of objects) {
      this.add({ file, object });
    }
  }
  private add(found: Found) {
    const { type, id, name } = found.object;
    addTo(this.byNumber, numberKey(type, id), found);
    addTo(this.byName, nameKey(type, name), found);
    for (const [key, subscriber] of subscribersOf(found.object)) {
      addTo(this.byEvent, key, { ...found, function: subscriber });
    }
  }
  private remove(file: string, object: ObjectDeclaration) {
    const { type, id, name } = object;
    removeFrom(this.byNumber, numberKey(type, id), file);
    removeFrom(this.byName, nameKey(type, name), file);
    for (const [key] of subscribersOf(object)) {
      removeFrom(this.byEvent, key, file);
    }
  }
}

function addTo<T extends Found>(map: Map<string, T[]>, key: string, found: T) {
  const all = map.get(key);
  if (all) {
    all.push(found);
  } else {
    map.set(key, [found]);
  }
}

function removeFrom<T extends Found>(map: Map<string, T[]>, key: string, file: string) {
  const left = map.get(key)?.filter((found) => found.file !== file);
  if (left?.length) {
    map.set(key, left);
  } else {
    map.delete(key);
  }
}

function* subscribersOf({ type, functions }: ObjectDeclaration): Generator<[key: string, FunctionDeclaration]> {
  if (type !== 'Codeunit') {
    return;
  }
  for (const candidate of functions) {
    const { subscribes } = candidate;
    if (subscribes) {
      yield [eventKey(subscribes.type, subscribes.object, subscribes.event), candidate];
    }
  }
}

/** The last thing that begins on this line or above it. */
function lastAbove<T extends { at: number }>(things: T[], line: number): T | undefined {
  let last: T | undefined;
  for (const thing of things) {
    if (unpack(thing.at).line <= line && (!last || thing.at > last.at)) {
      last = thing;
    }
  }
  return last;
}
