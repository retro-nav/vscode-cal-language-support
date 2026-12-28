// B11: every name in real C/AL is found or unknown, never "not there". Prints numbers, and with NAMES=1 the names. Folders are arguments.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  CalDocument,
  K,
  type ObjectDeclaration,
  type Workspace,
  bindings,
  childrenOf,
  declarations,
  decode,
  detectEncoding,
  fold,
  looksLikeCal,
} from './src/index.ts';

const files: string[] = [];
const walk = (path: string) => {
  if (statSync(path).isDirectory()) {
    for (const f of readdirSync(path)) {
      walk(join(path, f));
    }
  } else if (/\.(txt|cal|nav)$/i.test(path)) {
    files.push(path);
  }
};
for (const root of process.argv.slice(2)) {
  walk(root);
}
const docs: { file: string; doc: CalDocument; objects: ObjectDeclaration[] }[] = [];
const byId = new Map<string, ObjectDeclaration>();
const byName = new Map<string, ObjectDeclaration>();
for (const file of files) {
  const bytes = readFileSync(file);
  const text = decode(bytes, detectEncoding(bytes).encoding);
  if (!looksLikeCal(text)) {
    continue;
  }
  const doc = new CalDocument(text);
  const objects = declarations(doc);
  docs.push({ file, doc, objects });
  for (const o of objects) {
    byId.set(`${o.type} ${o.id}`, o);
    byName.set(`${o.type} ${fold(o.name)}`, o);
  }
}
const workspace: Workspace = {
  object: (type, id) => byId.get(`${type} ${id}`),
  named: (type, name) => byName.get(`${type} ${fold(name)}`),
};
const count = new Map<string, number>();
const add = (key: string) => count.set(key, (count.get(key) ?? 0) + 1);
let names = 0;
let wrong = 0;
for (const { file, doc, objects } of docs) {
  const places = [...childrenOf({ node: doc.root, start: 0 })].filter((p) => p.node.kind === K.ObjectDecl);
  places.forEach((place, i) => {
    for (const b of bindings(doc, place, objects[i], workspace)) {
      names++;
      add(b.meaning.is === 'unknown' ? `unknown ${b.meaning.why}` : b.meaning.is);
      if (b.meaning.is !== 'no member') {
        continue;
      }
      wrong++;
      if (process.env.NAMES) {
        console.log(
          `${file}:${doc.text.slice(0, b.start).split(/\r\n|\r|\n/).length} ${objects[i].type} ${doc.text.slice(b.start, b.end)} (${b.meaning.of || 'on its own'})`,
        );
      }
    }
  });
}
console.log(JSON.stringify({ files: docs.length, names, wrong, ...Object.fromEntries(count) }));
process.exit(names && !wrong ? 0 : 1);
