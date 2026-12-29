// D9: in real files, makes the mistakes that the quick fixes repair, and repairs them. The repaired text must be the same bytes again, or for a
// new variable have no new problem. Prints numbers, and with NAMES=1 what went wrong. Folders are arguments.
import { corpusTexts, count, lineOf, workspaceOf } from './corpus.ts';
import {
  type Binding,
  CalDocument,
  type Edit,
  ExpressionTypes,
  Meanings,
  type Placed,
  type QuickFix,
  SyntaxKind,
  applyEdits,
  childrenOf,
  declarations,
  fixesAt,
  fixesOf,
  looksLikeCal,
  partsOf,
  typeProblems,
} from '../src/index.ts';

/** Every mistake means reading the names again, so each file gets only some of each kind. */
const MOST_PER_FILE = Number(process.env.MOST ?? 10);
const UNDECLARED = 'Zzyx';
const LOGICAL = new Set<number>([SyntaxKind.And, SyntaxKind.Or, SyntaxKind.Xor]);
const SHORTEST_NAME = 5;

const documents = [...corpusTexts(process.argv.slice(2))]
  .filter(({ text }) => looksLikeCal(text))
  .map(({ file, text }) => ({ file, doc: new CalDocument(text) }));
const workspace = workspaceOf(documents.flatMap(({ doc }) => declarations(doc)));

const results = new Map<string, number>();
let wrong = 0;

function report(isRight: boolean, result: string, place: string) {
  count(results, result);
  if (!isRight) {
    wrong++;
    if (process.env.NAMES) {
      console.log(`${place} ${result}`);
    }
  }
}

const damaged = (doc: CalDocument, edits: Edit[]) => new CalDocument(applyEdits(doc.text, edits.toReversed()));
const repaired = (doc: CalDocument, { edits }: QuickFix) => applyEdits(doc.text, edits.toReversed());

function* placesOf(kind: number, place: Placed): Generator<Placed> {
  if (place.node.kind === kind) {
    yield place;
  }
  for (const child of place.node.children ? childrenOf(place) : []) {
    yield* placesOf(kind, child);
  }
}

/** So many of them, from everywhere in the file. */
function some<Item>(items: Item[]): Item[] {
  const step = Math.max(1, Math.floor(items.length / MOST_PER_FILE));
  return items.filter((_, index) => index % step === 0).slice(0, MOST_PER_FILE);
}

/** Compiled code has the parentheses that it needs. */
function checkNothingOffered(file: string, doc: CalDocument, meanings: Meanings) {
  for (const { start } of some([...placesOf(SyntaxKind.Comparison, { node: doc.root, start: 0 })])) {
    const offered = fixesAt(doc, meanings, start).length > 0;
    report(!offered, offered ? 'comparison wrongly offered a fix' : 'comparison', `${file}:${lineOf(doc.text, start)}`);
  }
}

/** `(a = b) AND (c = d)` → `a = b AND c = d`, and back. */
function checkParentheses(file: string, doc: CalDocument) {
  const root = { node: doc.root, start: 0 };
  const conditions = [...placesOf(SyntaxKind.Product, root), ...placesOf(SyntaxKind.Sum, root)].filter(isOfComparisons);
  for (const condition of some(conditions)) {
    const edits = partsOf(condition).filter(isParenthesized).flatMap(withoutParentheses);
    const without = damaged(doc, edits);
    const [fix] = fixesAt(without, new Meanings(without, workspace), condition.start);
    const isSame = fix && repaired(without, fix) === doc.text;
    const result = isSame ? 'parentheses restored' : 'parentheses put elsewhere';
    report(isSame ?? true, fix ? result : 'parentheses not offered', `${file}:${lineOf(doc.text, condition.start)}`);
  }
}

const isParenthesized = ({ node }: Placed) => node.kind === SyntaxKind.Parenthesized;

function isOfComparisons(expression: Placed): boolean {
  const parts = partsOf(expression);
  return parts.every((part) => LOGICAL.has(part.node.kind) || isPlainComparison(part));
}

function isPlainComparison(place: Placed): boolean {
  const inside = isParenthesized(place) ? partsOf(place)[1] : undefined;
  return inside?.node.kind === SyntaxKind.Comparison && inside.start === place.start + 1;
}

const withoutParentheses = ({ node, start }: Placed): Edit[] => [
  { start, end: start + 1, text: '' },
  { start: start + node.width - 1, end: start + node.width, text: '' },
];

/** Two letters change places, and the right name must be among those offered. */
function checkMisspelt(file: string, doc: CalDocument, names: Binding[]) {
  const long = names.filter((name) => /^[a-z]+$/i.test(textOf(doc, name)) && name.end - name.start >= SHORTEST_NAME);
  for (const { start, end } of some(long)) {
    const right = doc.text.slice(start, end);
    const misspelt = right[0] + right[2] + right[1] + right.slice(3);
    const changed = damaged(doc, [{ start, end, text: misspelt }]);
    const meanings = new Meanings(changed, workspace);
    if (misspelt.toLowerCase() === right.toLowerCase() || meanings.at(start)?.meaning.is !== 'unknown') {
      continue;
    }
    const fixes = fixesOf(changed, meanings, workspace, { code: 'unknown-name', start, end });
    const isFound = fixes.some((fix) => repaired(changed, fix).toLowerCase() === doc.text.toLowerCase());
    report(true, isFound ? 'name corrected' : 'name not offered', `${file}:${lineOf(doc.text, start)}`);
  }
}

/** A variable gets a name that nothing declares, and is declared again under it. */
function checkUndeclared(file: string, doc: CalDocument, names: Binding[]) {
  for (const { start, end } of some(names.filter(({ meaning }) => meaning.is === 'variable'))) {
    const changed = damaged(doc, [{ start, end, text: UNDECLARED }]);
    const range = { start, end: start + UNDECLARED.length };
    const fixes = fixesOf(changed, new Meanings(changed, workspace), workspace, { code: 'unknown-name', ...range });
    const fix = fixes.find(({ title }) => title.startsWith('Declare'));
    if (!fix) {
      count(results, 'variable of unknown type');
      continue;
    }
    const declared = new CalDocument(repaired(changed, fix));
    const at = start + fix.edits[0].text.length;
    const isRight = isDeclaredAndFits(declared, at);
    report(
      isRight,
      isRight ? 'variable declared' : 'variable declared wrongly',
      `${file}:${lineOf(doc.text, start)} ${fix.title}`,
    );
  }
}

function isDeclaredAndFits(doc: CalDocument, at: number): boolean {
  const meanings = new Meanings(doc, workspace);
  const code = meanings.codeAt(at);
  if (!code || meanings.at(at)?.meaning.is !== 'variable') {
    return false;
  }
  const { place } = code;
  const names = meanings.between(place.start, place.start + place.node.width);
  return [...typeProblems(place, new ExpressionTypes(doc.text, names))].length === 0;
}

/** A subscriber that has taken over the parameters has nothing more to take over. */
function checkSubscribers(file: string, doc: CalDocument, meanings: Meanings) {
  for (const { start } of placesOf(SyntaxKind.Attribute, { node: doc.root, start: 0 })) {
    const fix = fixesAt(doc, meanings, start).find(({ title }) => title.startsWith('Take over'));
    if (!fix) {
      continue;
    }
    const changed = new CalDocument(repaired(doc, fix));
    const isDone = !fixesAt(changed, new Meanings(changed, workspace), start).length;
    const isRight = isDone && changed.problems().length === doc.problems().length;
    report(isRight, isRight ? 'subscriber completed' : 'subscriber not right', `${file}:${lineOf(doc.text, start)}`);
  }
}

const textOf = (doc: CalDocument, { start, end }: Binding) => doc.text.slice(start, end);

for (const { file, doc } of documents) {
  const meanings = new Meanings(doc, workspace);
  const names = [...meanings.code()]
    .flatMap(({ names }) => [...names])
    .filter(({ meaning, declares }) => !declares && ['variable', 'field', 'function'].includes(meaning.is));
  checkNothingOffered(file, doc, meanings);
  checkParentheses(file, doc);
  checkMisspelt(file, doc, names);
  checkUndeclared(file, doc, names);
  checkSubscribers(file, doc, meanings);
}
console.log(JSON.stringify({ files: documents.length, wrong, ...Object.fromEntries(results) }));
process.exit(documents.length && !wrong ? 0 : 1);
