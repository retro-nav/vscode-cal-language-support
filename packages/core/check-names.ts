// B11: every name in real C/AL is found or unknown, never "not there". Prints numbers, and with NAMES=1 the names. Folders are arguments.
import { corpusTexts, count, lineOf, workspaceOf } from './checks/corpus.ts';
import {
  type Binding,
  CalDocument,
  SyntaxKind,
  type ObjectDeclaration,
  bindings,
  childrenOf,
  declarations,
  looksLikeCal,
} from './src/index.ts';

interface CorpusDocument {
  file: string;
  doc: CalDocument;
  objects: ObjectDeclaration[];
}

const documents: CorpusDocument[] = [];
for (const { file, text } of corpusTexts(process.argv.slice(2))) {
  if (looksLikeCal(text)) {
    const doc = new CalDocument(text);
    documents.push({ file, doc, objects: declarations(doc) });
  }
}
const workspace = workspaceOf(documents.flatMap(({ objects }) => objects));

let names = 0;
let wrong = 0;
const meanings = new Map<string, number>();
for (const document of documents) {
  const { doc, objects } = document;
  const places = [...childrenOf({ node: doc.root, start: 0 })].filter(
    ({ node }) => node.kind === SyntaxKind.ObjectDecl,
  );
  places.forEach((place, index) => {
    for (const binding of bindings(doc, place, objects[index], workspace)) {
      const { meaning } = binding;
      names++;
      count(meanings, meaning.is === 'unknown' ? `unknown ${meaning.why}` : meaning.is);
      if (meaning.is === 'no member') {
        wrong++;
        report(document, objects[index], { ...binding, owner: meaning.of });
      }
    }
  });
}
console.log(JSON.stringify({ files: documents.length, names, wrong, ...Object.fromEntries(meanings) }));
process.exit(names && !wrong ? 0 : 1);

function report(
  { file, doc }: CorpusDocument,
  { type }: ObjectDeclaration,
  { start, end, owner }: Pick<Binding, 'start' | 'end'> & { owner: string },
) {
  if (process.env.NAMES) {
    const name = doc.text.slice(start, end);
    console.log(`${file}:${lineOf(doc.text, start)} ${type} ${name} (${owner || 'on its own'})`);
  }
}
