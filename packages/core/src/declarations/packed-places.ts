import type { ObjectDeclaration } from './object-declaration.ts';

const COLUMNS = 4096;

function* placesIn(object: ObjectDeclaration): Generator<{ at: number }> {
  yield object;
  yield* object.fields;
  yield* object.functions;
  yield* object.columns;
}

/** Line and column in one number, so that a place can be shown without the text it is in. */
export function pack(
  objects: ObjectDeclaration[],
  lines: { position(offset: number): { line: number; character: number } },
  firstLine = 0,
) {
  for (const object of objects) {
    for (const place of placesIn(object)) {
      const { line, character } = lines.position(place.at);
      place.at = (firstLine + line) * COLUMNS + Math.min(character, COLUMNS - 1);
    }
    object.packed = true;
  }
  return objects;
}

/** The same places, so many lines further down. */
export function moveDown(objects: ObjectDeclaration[], lines: number) {
  if (!lines) {
    return;
  }
  for (const object of objects) {
    for (const place of placesIn(object)) {
      place.at += lines * COLUMNS;
    }
  }
}

export const unpack = (at: number) => ({ line: Math.floor(at / COLUMNS), character: at % COLUMNS });
