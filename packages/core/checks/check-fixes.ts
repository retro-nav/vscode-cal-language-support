// D9: in real files, makes the mistakes that the quick fixes repair, and repairs them. The repaired text must be the same bytes again. For a
// misspelt name that is one of up to three offers; a new variable must fit all its uses. What is not offered is counted, and no failure. Prints numbers, and with NAMES=1 what went wrong. Folders are arguments.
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
  for (const { start } of some([...placesOf(SyntaxKind.Comparison, rootOf(doc))])) {
    const offered = fixesAt(doc, meanings, workspace, start).length > 0;
    report(!offered, offered ? 'comparison wrongly offered a fix' : 'comparison', `${file}:${lineOf(doc.text, start)}`);
  }
}

/** `(a = b) AND (c = d)` → `a = b AND c = d`, and back. */
function checkParentheses(file: string, doc: CalDocument) {
  const root = rootOf(doc);
  const conditions = [...placesOf(SyntaxKind.Product, root), ...placesOf(SyntaxKind.Sum, root)].filter(isOfComparisons);
  for (const condition of some(conditions)) {
    const edits = partsOf(condition).filter(isParenthesized).flatMap(withoutParentheses);
    const without = damaged(doc, edits);
    const [fix] = fixesAt(without, new Meanings(without, workspace), workspace, condition.start);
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
    if (misspelt.toLowerCase() === right.toLowerCase() || meanings.at(start)?.meaning.is !== 'no member') {
      continue;
    }
    const fixes = fixesOf(changed, meanings, workspace, { code: 'unknown-name', start, end });
    const isFound = fixes.some((fix) => repaired(changed, fix).toLowerCase() === doc.text.toLowerCase());
    report(true, isFound ? 'name corrected' : 'name not offered', `${file}:${lineOf(doc.text, start)}`);
  }
}

/** Everywhere in one function, a variable gets a name that nothing declares; then it is declared again under it. */
function checkUndeclared(file: string, doc: CalDocument, pieces: Binding[][]) {
  const variables = pieces.flatMap((names) =>
    [...Map.groupBy(names, placeOfVariable)].filter(([at]) => at >= 0).map(([, uses]) => uses),
  );
  for (const uses of some(variables)) {
    const [{ start, end }] = uses;
    const changed = damaged(
      doc,
      uses.map((use) => ({ start: use.start, end: use.end, text: UNDECLARED })),
    );
    const range = { start, end: start + UNDECLARED.length };
    const fixes = fixesOf(changed, new Meanings(changed, workspace), workspace, { code: 'unknown-name', ...range });
    const fix = fixes.find(({ title }) => title.startsWith('Declare'));
    if (!fix) {
      count(results, 'variable without a certain type');
      continue;
    }
    const declared = new CalDocument(repaired(changed, fix));
    const isRight = isDeclaredAndFits(declared, start + fix.edits[0].text.length);
    const place = `${file}:${lineOf(doc.text, start)} ${doc.text.slice(start, end)}, ${fix.title}`;
    report(isRight, isRight ? 'variable declared' : 'variable declared wrongly', place);
  }
}

const placeOfVariable = ({ meaning }: Binding) => (meaning.is === 'variable' ? meaning.variable.at : -1);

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

/** `VAR` is taken from a parameter, or given to it, and the subscriber must get its own text back. */
function checkSubscribers(file: string, doc: CalDocument, meanings: Meanings) {
  for (const attribute of placesOf(SyntaxKind.Attribute, rootOf(doc))) {
    const place = `${file}:${lineOf(doc.text, attribute.start)}`;
    if (!/^\[EventSubscriber/i.test(doc.slice(attribute))) {
      continue;
    }
    const isOffered = fixesAt(doc, meanings, workspace, attribute.start).length > 0;
    report(!isOffered, isOffered ? 'subscriber wrongly offered a fix' : 'subscriber', place);
    const name = doc.text.indexOf('(', attribute.start + attribute.node.width) + 1;
    const isReference = doc.text.startsWith('VAR ', name);
    const changed = damaged(doc, [
      { start: name, end: isReference ? name + 4 : name, text: isReference ? '' : 'VAR ' },
    ]);
    const [fix] = fixesAt(changed, new Meanings(changed, workspace), workspace, attribute.start);
    const isRight = !fix || repaired(changed, fix) === doc.text;
    const result = fix ? 'subscriber restored' : 'subscriber of an event that is not here';
    report(isRight, isRight ? result : 'subscriber changed elsewhere', place);
  }
}

/** `;` before `ELSE`, and away again. */
function checkSemicolons(file: string, doc: CalDocument) {
  const choices = [...placesOf(SyntaxKind.IfStatement, rootOf(doc))].filter((place) => elseIn(place) > 1);
  for (const choice of some(choices)) {
    const { start, node } = partsOf(choice)[elseIn(choice) - 1];
    const at = start + node.width;
    const changed = damaged(doc, [{ start: at, end: at, text: ';' }]);
    const problem = changed.problems().find(({ code }) => code === 'semicolon-before-else');
    if (!problem) {
      count(results, 'semicolon that gives the ELSE to a CASE');
      continue;
    }
    const range = { start: problem.start, end: problem.start + 1 };
    const [fix] = fixesOf(changed, new Meanings(changed, workspace), workspace, {
      code: 'semicolon-before-else',
      ...range,
    });
    const isRight = fix !== undefined && repaired(changed, fix) === doc.text;
    report(isRight, isRight ? 'semicolon removed' : 'semicolon not removed', `${file}:${lineOf(doc.text, at)}`);
  }
}

const elseIn = (place: Placed) => partsOf(place).findIndex(({ node }) => node.kind === SyntaxKind.Else);
const rootOf = (doc: CalDocument): Placed => ({ node: doc.root, start: 0 });

const isUse = ({ meaning, declares }: Binding) => !declares && ['variable', 'field', 'function'].includes(meaning.is);
const textOf = (doc: CalDocument, { start, end }: Binding) => doc.text.slice(start, end);

for (const { file, doc } of documents) {
  const meanings = new Meanings(doc, workspace);
  const pieces = [...meanings.code()].map(({ names }) => names.filter(isUse));
  checkNothingOffered(file, doc, meanings);
  checkParentheses(file, doc);
  checkMisspelt(file, doc, pieces.flat());
  checkUndeclared(file, doc, pieces);
  checkSemicolons(file, doc);
  checkSubscribers(file, doc, meanings);
}
console.log(JSON.stringify({ files: documents.length, wrong, ...Object.fromEntries(results) }));
process.exit(documents.length && !wrong ? 0 : 1);
