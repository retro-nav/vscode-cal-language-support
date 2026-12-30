// Makes an export of 300 MB from the objects of the open library.
import { appendFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CalDocument, SyntaxKind, type Placed, childrenOf } from '@cal/core';

const LIBRARY = 'corpus/cal-open-library/BaseApp';
const FILES = 10_000;
const BYTES = 300e6;
/** The trigger of the object itself, before which more functions can stand. */
const LAST_BLOCK = /[\r\n] {4}BEGIN\s+(?:\{|END\.)/;

interface Library {
  objects: string[];
  functions: string[];
}

function readLibrary(): Library {
  const library: Library = { objects: [], functions: [] };
  const names = readdirSync(LIBRARY).filter((name) => /\.txt$/i.test(name));
  for (const name of names.sort()) {
    const text = readFileSync(join(LIBRARY, name), 'latin1');
    const doc = new CalDocument(text);
    if (doc.problems().length || !text.includes('OBJECT')) {
      continue; // some files of the library are blank
    }
    library.objects.push(text);
    library.functions.push(...functionsOf(doc));
  }
  return library;
}

function functionsOf(doc: CalDocument): string[] {
  const inside = (places: Placed[]) => places.flatMap((place) => [...childrenOf(place)]);
  const sections = inside(inside([{ node: doc.root, start: 0 }])).filter(
    ({ node }) => node.kind === SyntaxKind.Section,
  );
  return inside(sections)
    .filter(({ node }) => node.kind === SyntaxKind.Function)
    .map((place) => doc.slice(place));
}

/** Whole objects, their code made longer with functions of other objects, each with a number and name of its own. The result is the size. */
export function makeExport(folder: string): number {
  const { objects, functions } = readLibrary();
  mkdirSync(folder, { recursive: true });
  let functionCount = 0;
  let bytes = 0;
  const functionsUpTo = (length: number, wanted: number) => {
    const added: string[] = [];
    for (let size = length; size < wanted; functionCount++) {
      const name = `$1$2$3${functionCount % 5000}`;
      const copy = functions[functionCount % functions.length].replace(/(PROCEDURE )("?)(\w+)/, name);
      added.push(`    ${copy}\r\n\r\n`);
      size += copy.length + 8;
    }
    return added.join('');
  };
  for (let i = 0; i < FILES; i++) {
    const object = renumbered(objects[i % objects.length], i);
    const end = object.search(LAST_BLOCK) + 1;
    const wanted = (BYTES / FILES) * (0.2 + 1.6 * ((i * 0.618) % 1));
    const added = end > 0 ? functionsUpTo(object.length, wanted) : '';
    const text = object.slice(0, end) + added + object.slice(end);
    bytes += text.length;
    writeFileSync(join(folder, `${i}.txt`), text, 'latin1');
  }
  return bytes;
}

/** The same export as one file. */
export function joinFiles(folder: string, into: string) {
  mkdirSync(into, { recursive: true });
  for (const name of readdirSync(folder)) {
    appendFileSync(join(into, 'all.txt'), readFileSync(join(folder, name)));
  }
}

const renumbered = (object: string, i: number) =>
  object.replace(/^OBJECT (\w+) \d+ (.*)$/m, (_, type, name) => `OBJECT ${type} ${50000 + i} ${name.trim()} ${i}`);
