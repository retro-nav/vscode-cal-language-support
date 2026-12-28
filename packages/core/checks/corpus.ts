// What the checks on real files share: finding and reading them, and a workspace made of their objects.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { type ObjectDeclaration, type Workspace, decode, detectEncoding, foldCase } from '../src/index.ts';

export interface CorpusText {
  file: string;
  text: string;
}

export function* corpusTexts(folders: string[]): Generator<CorpusText> {
  for (const folder of folders) {
    for (const file of exportsIn(folder)) {
      const bytes = readFileSync(file);
      yield { file, text: decode(bytes, detectEncoding(bytes).encoding) };
    }
  }
}

function* exportsIn(path: string): Generator<string> {
  if (statSync(path).isDirectory()) {
    for (const name of readdirSync(path)) {
      yield* exportsIn(join(path, name));
    }
  } else if (/\.(txt|cal|nav)$/i.test(path)) {
    yield path;
  }
}

export function workspaceOf(objects: Iterable<ObjectDeclaration>): Workspace {
  const byId = new Map<string, ObjectDeclaration>();
  const byName = new Map<string, ObjectDeclaration>();
  const doubled = new Set<string>();
  for (const object of objects) {
    const key = `${object.type} ${object.id}`;
    if (byId.has(key)) {
      doubled.add(key);
    }
    byId.set(key, object);
    if (object.name) {
      byName.set(`${object.type} ${foldCase(object.name)}`, object);
    }
  }
  return {
    object: (type, id) => byId.get(`${type} ${id}`),
    named: (type, name) => byName.get(`${type} ${foldCase(name)}`),
    isDoubled: ({ type, id }) => doubled.has(`${type} ${id}`),
  };
}

export const lineOf = (text: string, offset: number) => text.slice(0, offset).split(/\r\n|\r|\n/).length;

export function count<Key>(counts: Map<Key, number>, key: Key) {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}
