// The first pass skips bodies. It must find the same declarations as reading everything: in real C/AL, and in the cases.
import { basename } from 'node:path';
import { corpusTexts } from './checks/corpus.ts';
import { CalDocument, declarations } from './src/index.ts';

const totals = { files: 0, objects: 0, fields: 0, functions: 0, wrong: 0 };
for (const { file, text } of corpusTexts(process.argv.slice(2))) {
  if (!/^\uFEFF?\s*OBJECT /.test(text)) {
    continue;
  }
  const document = new CalDocument(text);
  const complete = declarations(document);
  const firstPass = declarations(CalDocument.declarations(text));
  totals.files++;
  for (const object of complete) {
    totals.objects++;
    totals.fields += object.fields.length;
    totals.functions += object.functions.length;
  }
  if (JSON.stringify(complete) !== JSON.stringify(firstPass)) {
    totals.wrong++;
    console.log(`${document.problems().length ? 'damaged ' : ''}${basename(file)}: differs`);
  }
}
console.log(JSON.stringify(totals));
process.exit(totals.files && !totals.wrong ? 0 : 1);
