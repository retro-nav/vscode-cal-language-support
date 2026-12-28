// The first pass skips bodies. It must find the same declarations as reading everything: in real C/AL, and in the cases.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { CalDocument, declarations, decode, detectEncoding } from './src/index.ts';

let files = 0;
let objects = 0;
let fields = 0;
let functions = 0;
let wrong = 0;
for (const dir of process.argv.slice(2)) {
  for (const e of readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (!e.isFile() || !/\.(txt|cal|nav)$/i.test(e.name)) {
      continue;
    }
    const bytes = new Uint8Array(readFileSync(join(e.parentPath, e.name)));
    const text = decode(bytes, detectEncoding(bytes).encoding);
    if (!/^\uFEFF?\s*OBJECT /.test(text)) {
      continue;
    }
    const full = new CalDocument(text);
    const all = declarations(full);
    const quick = declarations(CalDocument.declarations(text));
    files++;
    for (const o of all) {
      objects++;
      fields += o.fields.length;
      functions += o.functions.length;
    }
    if (JSON.stringify(all) !== JSON.stringify(quick)) {
      wrong++;
      console.log(`${full.problems().length ? 'damaged ' : ''}${e.name}: differs`);
    }
  }
}
console.log(JSON.stringify({ files, objects, fields, functions, wrong }));
process.exit(files && !wrong ? 0 : 1);
