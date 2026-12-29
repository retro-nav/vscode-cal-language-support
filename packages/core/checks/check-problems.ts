// D1: compiled C/AL has no semantic error (SEM-101), and all its types go together (SEM-005 to SEM-007). Prints numbers, and with NAMES=1 the places. Folders are arguments.
import { corpusTexts, count, lineOf, workspaceOf } from './corpus.ts';
import {
  CalDocument,
  type CodeProblem,
  ExpressionTypes,
  Meanings,
  declarations,
  isOnAtFirst,
  lookOf,
  looksLikeCal,
  problemsToReport,
  semanticProblems,
  typeProblems,
} from '../src/index.ts';

/** Real mistakes in published files: no compiler has seen them together. */
const KNOWN = new Map([
  // Codeunit 3038 declares Transform with three parameters, and this test passes two.
  ['corpus/cal-open-library/Test/COD146038.txt:36', 'too-few-arguments'],
  // The Spanish text belongs to another message.
  ['corpus/nav-exports/modified/COD9999.TXT:22', 'placeholders-differ'],
]);

const documents = [...corpusTexts(process.argv.slice(2))]
  .filter(({ text }) => looksLikeCal(text))
  .map(({ file, text }) => ({ file, doc: new CalDocument(text) }));
const workspace = workspaceOf(documents.flatMap(({ doc }) => declarations(doc)));

/** What is shown and what is only measured, each once. */
function problemsIn(doc: CalDocument): Iterable<CodeProblem> {
  const meanings = new Meanings(doc, workspace);
  const shown: CodeProblem[] = [...problemsToReport(doc, meanings)].flat();
  const found = [...shown, ...measuredProblems(doc.text, meanings)];
  return new Map(found.map((problem) => [`${problem.code} ${problem.start}`, problem])).values();
}

function* measuredProblems(text: string, meanings: Meanings): Generator<CodeProblem> {
  yield* semanticProblems(meanings);
  for (const { place, names } of meanings.code()) {
    yield* typeProblems(place, new ExpressionTypes(text, names));
  }
}

const problems = new Map<string, number>();
/** No mistakes, or nothing that is shown without being asked for. */
const others = new Map<string, number>();
const isMistake = (code: string) => isOnAtFirst(code) && !['faded', 'struck'].includes(lookOf(code) ?? '');
let known = 0;
for (const { file, doc } of documents) {
  for (const { code, start, end } of problemsIn(doc)) {
    const place = `${file}:${lineOf(doc.text, start)}`;
    if (KNOWN.get(place) === code) {
      known++;
      continue;
    }
    count(isMistake(code) ? problems : others, code);
    if (process.env.NAMES) {
      console.log(`${place} ${code} ${doc.text.slice(start, end)}`);
    }
  }
}
console.log(
  JSON.stringify({
    files: documents.length,
    known,
    ...Object.fromEntries(problems),
    others: Object.fromEntries(others),
  }),
);
process.exit(documents.length && !problems.size ? 0 : 1);
