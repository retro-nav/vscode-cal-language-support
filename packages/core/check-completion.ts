// C17: with the cursor before each name in real C/AL, that name is among the proposals. Prints numbers, and with NAMES=1 what is missing. Folders are arguments.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { type Binding, CalDocument, Meanings, type ObjectDeclaration, type Workspace, completion, declarations, decode, detectEncoding, fold, looksLikeCal, unquoted } from './src/index.ts';

const files: string[] = [];
const walk = (path: string) => { if (statSync(path).isDirectory()) for (const f of readdirSync(path)) walk(join(path, f)); else if (/\.(txt|cal|nav)$/i.test(path)) files.push(path); };
for (const root of process.argv.slice(2)) walk(root);
const byId = new Map<string, ObjectDeclaration>(), byName = new Map<string, ObjectDeclaration>(), docs: { file: string; doc: CalDocument }[] = [];
for (const file of files) {
  const bytes = readFileSync(file), text = decode(bytes, detectEncoding(bytes).encoding);
  if (!looksLikeCal(text)) continue;
  const doc = new CalDocument(text);
  docs.push({ file, doc });
  for (const o of declarations(doc)) { byId.set(`${o.type} ${o.id}`, o); byName.set(`${o.type} ${fold(o.name)}`, o); }
}
const workspace: Workspace = { object: (type, id) => byId.get(`${type} ${id}`), named: (type, name) => byName.get(`${type} ${fold(name)}`) };
/** What is known, and what the place itself does not offer: numbers, and objects by name, which the server lists. */
const counts = (b: Binding) => !b.declares && b.meaning.is !== 'unknown' && b.meaning.is !== 'no member' && b.meaning.is !== 'object';
let asked = 0, missing = 0, slowest = 0;
const after = new Map<string, number>();
for (const { file, doc } of docs) {
  const meanings = new Meanings(doc, workspace);
  for (const b of meanings.between(0, doc.text.length)) {
    const written = doc.text.slice(b.start, b.end);
    if (!counts(b) || /^\d/.test(written) || !meanings.codeAt(b.start) || (b.meaning.is === 'word' && /^BREAK$/i.test(written))) continue; // the statement
    asked++;
    const started = performance.now(), c = completion(doc, meanings, workspace, b.start);
    slowest = Math.max(slowest, performance.now() - started);
    if (c) after.set(c.after, (after.get(c.after) ?? 0) + 1);
    const name = fold(unquoted(written).trim());
    if (c?.names.some(n => fold(n.name.trim()) === name)) continue;
    // `Boat.SETRANGE(Boat."No.",…)`: the record again, before its field. F-CMP-4 offers the fields.
    if (c?.after === 'argument' && doc.text[b.end] === '.') continue;
    missing++;
    if (process.env.NAMES) console.log(`${file}:${doc.text.slice(0, b.start).split(/\r\n|\r|\n/).length} ${written} (${b.meaning.is}, ${c ? `after ${c.after}, ${c.names.length} names` : 'no proposals'})`);
  }
}
console.log(JSON.stringify({ files: docs.length, asked, missing, slowest: `${slowest.toFixed(0)} ms`, ...Object.fromEntries(after) }));
process.exit(asked && !missing ? 0 : 1);
