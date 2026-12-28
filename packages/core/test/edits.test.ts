// Q-COR-2, Q-COR-3, FMT-060: whatever is typed or broken, the tree covers the text, and reading a part gives the same as reading everything.
import { expect, test } from 'vitest';
import {
  type Binding,
  CalDocument,
  type Edit,
  type Green,
  SyntaxKind,
  Lines,
  Meanings,
  type Placed,
  bindings,
  childrenOf,
  declarations,
  folds,
  isTrivia,
  outline,
  selections,
} from '../src/index.ts';
import { dump, walk } from './shape.ts';
import { listSources, readSource } from './sources.ts';

interface Source {
  file: string;
  text: string;
}
const readAll = (folder: string): Source[] => listSources(folder).map((file) => ({ file, text: readSource(file) }));
const cases = readAll('conformance');
const real = readAll('corpus/cal-open-library').filter(({ text }) => text.length > 500 && text.length < 30000);
const EDITS_PER_CASE = Number(process.env.EDITS ?? 60);

const lastOf = <Item>(items: readonly Item[]): Item => {
  const last = items.at(-1);
  if (last === undefined) {
    throw new Error('There is none');
  }
  return last;
};
const ofKind = (doc: CalDocument, kind: number) => [...walk(doc)].filter(({ node }) => node.kind === kind);

/** Always the same numbers, so that a failure can be repeated. */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    // In integers throughout: with a product above 2^53 the numbers begin to repeat after a few thousand.
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}
/** A whole number below `end`. */
const pick = (next: () => number, end: number) => Math.floor(next() * end);
const SNIPPETS = [
  ';',
  "'",
  '"',
  '{',
  '}',
  '(',
  ')',
  '[',
  ']',
  'BEGIN',
  'END',
  'END;',
  ' ELSE ',
  '//',
  '\r\n',
  ' ',
  'x',
  '=',
  ':=',
  'PROCEDURE A@9();',
  'VAR',
  '1',
  '..',
  'CASE x OF',
  '@',
  ',',
  '}\r\n',
  '{ 5 ;',
  '\r\n  CODE\r\n  {\r\n',
  '\r\n  KEYS\r\n  {',
  'END_OF_RDLDATA',
];

/** The tree covers the text and hides nothing. */
function expectSound(doc: CalDocument, where: string) {
  expect(doc.root.width, where).toBe(doc.text.length);
  for (const place of walk(doc)) {
    if (place.node.kind === SyntaxKind.Whitespace && /[^\s\x00-\x1f\ufeff]/.test(doc.slice(place))) {
      expect.fail(`${where}: text hidden as space: ${doc.slice(place)}`);
    }
  }
}
const isAsReadAtOnce = (doc: CalDocument) => dump(doc.root) === dump(new CalDocument(doc.text).root);

const NOWHERE = { object: () => undefined, named: () => undefined };
const inWords = (found: Iterable<Binding>) =>
  [...found].map(({ start, end, meaning }) => `${start} ${end} ${meaning.is}`).sort();
/** What is kept from before the change must be true after it, and names that are read one by one are the same as all together. */
function expectFresh(doc: CalDocument, where: string) {
  const fresh = new CalDocument(doc.text);
  const declared = declarations(fresh);
  expect(declarations(doc), where).toEqual(declared);
  const together = [...childrenOf({ node: fresh.root, start: 0 })]
    .filter(({ node }) => node.kind === SyntaxKind.ObjectDecl)
    .flatMap((place, i) => bindings(fresh, place, declared[i], NOWHERE));
  const oneByOne = new Meanings(doc, NOWHERE).between(0, doc.text.length);
  expect(inWords(oneByOne), where).toEqual(inWords(together));
}

/** Types a snippet, or replaces or removes a few signs, or many. */
function randomEdit(next: () => number, text: string): Edit {
  const start = pick(next, text.length);
  const kind = next();
  if (kind < 0.4) {
    return { start, end: start, text: SNIPPETS[pick(next, SNIPPETS.length)] };
  }
  const end = Math.min(text.length, start + 1 + pick(next, kind < 0.9 ? 4 : 200));
  return { start, end, text: next() < 0.5 ? '' : SNIPPETS[pick(next, SNIPPETS.length)] };
}
/** Edits the document and checks the tree. True when it was read in part. */
function editAndCheck(doc: CalDocument, edit: Edit, file: string): boolean {
  const before = doc.text;
  doc.edit(edit);
  const isPart = doc.lastParse === 'part';
  if (isPart && !isAsReadAtOnce(doc)) {
    const textBefore = before.slice(Math.max(0, edit.start - 60), edit.start);
    const textBehind = before.slice(edit.start, edit.end + 40);
    expect.fail(`${file}: ${JSON.stringify(edit)} at …${textBefore}│${textBehind}…`);
  }
  expectSound(doc, `${file} ${JSON.stringify(edit)}`);
  return isPart;
}
function typeInto(files: readonly Source[], editsPerFile: number, seed: number) {
  const next = random(seed);
  let parts = 0;
  let total = 0;
  for (const { file, text } of files) {
    const doc = new CalDocument(text);
    for (let i = 0; i < editsPerFile; i++) {
      const edit = randomEdit(next, doc.text);
      parts += editAndCheck(doc, edit, file) ? 1 : 0;
      total++;
      if (i % 6 === 0) {
        expectFresh(doc, `${file} ${JSON.stringify(edit)}`);
      } else {
        declarations(doc);
      }
      if (i % 4 === 3) {
        doc.edit({ start: 0, end: doc.text.length, text }); // start again before nothing is left
      }
    }
  }
  return { parts, total };
}

test('typing in the cases', () => {
  expect(typeInto(cases, EDITS_PER_CASE, Number(process.env.SEED ?? 1)).total).toBeGreaterThan(1000);
});
test.runIf(real.length)('typing in real objects', () => {
  const { parts, total } = typeInto(real, EDITS_PER_CASE / 5, Number(process.env.SEED ?? 2));
  expect(parts / total).toBeGreaterThan(0.4);
});

/** Puts a sign in and takes it out again. True when putting it in was read in part. */
function typeAndRemove(text: string, at: number, sign: string, file: string): boolean {
  const doc = new CalDocument(text);
  const check = (what: string) => {
    if (doc.lastParse === 'part' && !isAsReadAtOnce(doc)) {
      expect.fail(`${file}: ${sign} ${what} at ${at}`);
    }
  };
  doc.edit({ start: at, end: at, text: sign });
  check('put in');
  const wasPart = doc.lastParse === 'part';
  doc.edit({ start: at, end: at + sign.length, text: '' });
  check('taken out');
  return wasPart;
}
test('a sign that breaks something, at every place of the awkward cases, and taken out again', () => {
  const awkward = ['FMT-022', 'FMT-032', 'FMT-034', 'DCL-030', 'PRP-007'];
  let parts = 0;
  for (const { file, text } of awkward.flatMap((id) => cases.filter((source) => source.file.includes(id)))) {
    for (const sign of ["'", '{', '}', ']', 'END', '//']) {
      for (let at = 0; at <= text.length; at++) {
        parts += typeAndRemove(text, at, sign, file) ? 1 : 0;
      }
    }
  }
  expect(parts).toBeGreaterThan(1000);
});

test('FMT-060: a part is not read alone when the text far behind it counts', () => {
  const functionText = (name: string, body = 'x := 1;') =>
    `    PROCEDURE ${name}@1();\r\n    BEGIN\r\n      ${body}\r\n    END;\r\n\r\n`;
  const head = 'OBJECT Report 50000 A\r\n{\r\n';
  const end = '    BEGIN\r\n    END.\r\n  }\r\n';
  // The change makes A longer by exactly one function, and what stands behind the section was not understood.
  const equal = `${head}  CODE\r\n  {\r\n${[...'ABCDE'].map((name) => functionText(name)).join('')}${end}  {\r\n    foo\r\n  }\r\n}\r\n`;
  const layout = `${head}  RDLDATA\r\n  {\r\n    abc\r\n  }\r\n  CODE\r\n  {\r\n${functionText('A')}${functionText('B')}${end}}\r\n`;
  // An ActionList that is not closed takes the space before the next section; a '}' there takes the line start from its name.
  const open =
    'OBJECT Page 50000 A\r\n{\r\n  PROPERTIES\r\n  {\r\n    SourceTable=Table18;\r\n    ActionList=ACTIONS\r\n    {\r\n      { 1   ;0   ;ActionContainer;\r\n                  Name=x }\r\n  CONTROLS\r\n  {\r\n    { 1   ;0   ;Container ;\r\n                ContainerType=ContentArea }\r\n\r\n  }\r\n  CODE\r\n  {\r\n\r\n    BEGIN\r\n    END.\r\n  }\r\n}\r\n';
  // Whether the first layout reaches to the mark depends on a line far behind it.
  const marks = `${head}  RDLDATA\r\n  {\r\n    x\r\n  }\r\n  CODE\r\n  {\r\n${functionText('A', '{\r\nOBJECT Table 18\r\n      }')}${end}  RDLDATA\r\n  {\r\n    y\r\n    END_OF_RDLDATA\r\n  }\r\n}\r\n`;
  const edits: [text: string, at: number, typed: string][] = [
    [equal, equal.indexOf('1;'), ' ( '.padEnd(functionText('A').length)],
    ['OBJECT t 3\n{CODE\r{{\nCODE\n{t BEGIN END.}}', 27, '}'],
    ['OBJECT e 0\n{CODE\n{{\nCONTROLS\r{{\nk=}}}', 34, '{'],
    [layout, layout.lastIndexOf('1;'), 'END_OF_RDLDATA'],
    [open, open.indexOf('  CONTROLS'), '    }'],
    [marks, marks.indexOf('OBJECT Table'), ' '],
    ['OBJECT e 6\n{CODE\n{\n}VAR\n}\nE', 24, '{'],
    ['OBJECT a 5\n{FIELDS\n{{\nOnV{\rFIELDS\n{{\nOna=BEGIN{\r}', 25, '=x'],
  ];
  const noFunction = new CalDocument('OBJECT a 5\n{CODE\n{LOCAL{\nPROCEDURE A@1();\r\n)');
  noFunction.edit({ start: 25, end: 43, text: '' });
  expect(dump(noFunction.root)).toBe(dump(new CalDocument(noFunction.text).root));
  for (const [text, at, typed] of edits) {
    const doc = new CalDocument(text);
    const before = dump(doc.root);
    doc.edit({ start: at, end: at, text: typed });
    expect(dump(doc.root), typed).toBe(dump(new CalDocument(doc.text).root));
    doc.edit({ start: at, end: at + typed.length, text: '' });
    expect(dump(doc.root), `without ${typed}`).toBe(before);
  }
});

const startsOf = (lines: Lines) => Array.from({ length: lines.count + 1 }, (_, line) => lines.start(line));
test('Q-PER-1: line starts follow an edit as if everything was read again', () => {
  const next = random(5);
  const pieces = ['\r', '\n', '\r\n', 'a', '', 'b\r\nc', '\n\r'];
  for (let round = 0; round < 300; round++) {
    let text = Array.from({ length: 12 }, () => pieces[pick(next, pieces.length)]).join('');
    const lines = new Lines(text);
    for (let i = 0; i < 10; i++) {
      const start = pick(next, text.length + 1);
      const end = Math.min(text.length, start + pick(next, 4));
      const typed = pieces[pick(next, pieces.length)];
      const before = text;
      text = text.slice(0, start) + typed + text.slice(end);
      lines.edit(start, end, typed.length, text);
      expect(startsOf(lines), JSON.stringify([before, start, end, typed])).toEqual(startsOf(new Lines(text)));
    }
  }
});

test('half a file, missing lines, shuffled lines', () => {
  const next = random(3);
  for (const { file, text } of [...cases, ...real.slice(0, 40)]) {
    const lines = text.split('\r\n');
    const variants = [
      text.slice(0, text.length / 2),
      text.slice(text.length / 2),
      lines.filter((_, i) => i % 5).join('\r\n'),
      lines.flatMap((line) => (next() < 0.1 ? [line, '§$ } ] %&'] : [line])).join('\r\n'),
      [...lines].sort(() => next() - 0.5).join('\r\n'),
      text + text,
    ];
    for (const [i, variant] of variants.entries()) {
      expectReadable(variant, `${file} variant ${i}`);
    }
  }
});
/** Everything that an editor asks for at once can be answered. */
function expectReadable(text: string, where: string) {
  const doc = new CalDocument(text);
  expectSound(doc, where);
  outline(doc);
  folds(doc, new Lines(text));
  selections(doc, text.length >> 1);
}

/** The tokens that somebody may have forgotten between these places. */
function* tokensBetween(doc: CalDocument, from: number, to: number): Generator<Placed> {
  for (const place of walk(doc)) {
    const { kind, width, children } = place.node;
    if (!children && !isTrivia(kind) && width && place.start >= from && place.start < to) {
      yield place;
    }
  }
}
const without = (text: string, { start, node }: Placed) => text.slice(0, start) + text.slice(start + node.width);

test('A9: without any single token, the functions after the damage stay the same', () => {
  const source = cases.find(({ file }) => file.includes('DCL-030'));
  if (!source) {
    throw new Error('The case DCL-030 is missing');
  }
  const { text } = source;
  const doc = new CalDocument(text);
  const functions = ofKind(doc, SyntaxKind.Function);
  const wanted = dump(lastOf(functions).node);
  let checked = 0;
  for (const token of tokensBetween(doc, functions[0].start, functions[1].start)) {
    const last = ofKind(new CalDocument(without(text, token)), SyntaxKind.Function).at(-1);
    expect(last && dump(last.node), `without ${doc.slice(token)}`).toBe(wanted);
    checked++;
  }
  expect(checked).toBeGreaterThan(30);
});

// Three entries each; nothing that is missing in the first may reach the third, or hide the second.
const OPEN = 'OBJECT KIND 1 A\r\n{\r\n  SECTION\r\n  {\r\n';
const guid = (digit: number) => `[{${String(digit).repeat(8)}-0000-0000-0000-000000000000}]`;
const ENTRIES: [string, string, (id: number, name: string) => string][] = [
  [
    'Page',
    'CONTROLS',
    (id, name) =>
      `    { ${id}   ;0   ;Field     ;\r\n                Name=${name};\r\n                CaptionML=[DEU=Eins;\r\n                           ENU=${name}];\r\n                SourceExpr=a + b;\r\n                OnValidate=BEGIN\r\n                             IF a THEN\r\n                               x := F(1);\r\n                           END;\r\n                            }\r\n\r\n`,
  ],
  [
    'Table',
    'FIELDS',
    (id, name) =>
      `    { ${id}   ;   ;${name.padEnd(20)};Code20        ;TableRelation=IF (Type=CONST(Item)) Item.No. WHERE (No.=FIELD(No.))\r\n                                                                 ELSE X;\r\n                                                   OnValidate=VAR\r\n                                                                a@1000 : Integer;\r\n                                                              BEGIN\r\n                                                                a := 1;\r\n                                                              END;\r\n\r\n                                                   CaptionML=[ENU=One;DEU=Eins] }\r\n`,
  ],
  [
    'MenuSuite',
    'MENUNODES',
    (id, name) =>
      `    {                ;${guid(id)} ;Name=${name};\r\n                                  MemberOfMenu=${guid(8)};\r\n                                  RunObjectType=Page }\r\n`,
  ],
];
test.each(ENTRIES)(
  'A9: without any single token of a %s entry, the entries after it stay the same',
  (kind, section, entry) => {
    const text = `${OPEN.replace('KIND', kind).replace('SECTION', section)}${entry(1, 'First')}${entry(2, 'Second')}${entry(3, 'Third')}  }\r\n  CODE\r\n  {\r\n\r\n    BEGIN\r\n    END.\r\n  }\r\n}\r\n`;
    const doc = new CalDocument(text);
    expect(doc.problems()).toEqual([]);
    const [first, second, third] = ofKind(doc, SyntaxKind.Entry);
    const severalErrors: string[] = [];
    const noError: string[] = [];
    for (const token of tokensBetween(doc, first.start, second.start)) {
      const what = `${JSON.stringify(doc.slice(token))} at ${token.start - first.start}`;
      const broken = new CalDocument(without(text, token));
      expectEntriesBehind(broken, [second.node, third.node], what);
      const problems = broken.problems();
      if (problems.length > 1) {
        severalErrors.push(`${what}: ${problems.map(({ code }) => code)}`);
      }
      // A GUID without its '[' is still read as one, so that sign is not asked for.
      // The ';' before END can be left out (STM-001), and without the one between two languages both are one text.
      const isNeeded = /^[{}\]();]$/.test(doc.slice(token)) && !/^;\s*(?:ENU=|DEU=|END;)/.test(text.slice(token.start));
      if (isNeeded && !problems.length) {
        noError.push(what);
      }
    }
    expect(severalErrors, 'more than one error for one mistake').toEqual([]);
    expect(noError, 'a missing sign without an error').toEqual([]);
  },
);
/** What is missing before them has changed neither the last entries nor the sections. */
function expectEntriesBehind(doc: CalDocument, [second, third]: [Green, Green], what: string) {
  const entries = ofKind(doc, SyntaxKind.Entry).map(({ node }) => dump(node));
  expect(entries.at(-1), `without ${what}, the third`).toBe(dump(third));
  expect(entries.at(-2), `without ${what}, the second`).toBe(dump(second));
  expect(ofKind(doc, SyntaxKind.SectionName).length, what).toBe(2);
}

test('Q-PER-1: the first line of a field, a property, a key and the documentation are read in part', () => {
  const text =
    'OBJECT Table 50000 A\r\n{\r\n  PROPERTIES\r\n  {\r\n    CaptionML=ENU=Old;\r\n  }\r\n  FIELDS\r\n  {\r\n    { 1   ;   ;First               ;Code20        }\r\n    { 2   ;   ;Second              ;Integer       ;OnValidate=BEGIN\r\n                                                                Second := 1;\r\n                                                              END;\r\n                                                               }\r\n  }\r\n  KEYS\r\n  {\r\n    {    ;First                                   ;Clustered=Yes }\r\n  }\r\n  CODE\r\n  {\r\n\r\n    BEGIN\r\n    {\r\n      Changed\r\n    }\r\n    END.\r\n  }\r\n}\r\n';
  for (const place of ['Old', 'First ', 'Code20', 'Second ', 'Clustered', 'Changed']) {
    for (const sign of ['x', ';', '}', '{', "'", '\r\n']) {
      const doc = new CalDocument(text);
      const at = text.indexOf(place) + 2;
      doc.edit({ start: at, end: at, text: sign });
      expect(dump(doc.root), `${sign} in ${place}`).toBe(dump(new CalDocument(doc.text).root));
      if (sign === 'x') {
        expect(doc.lastParse, place).toBe('part');
      }
    }
  }
});

/** Changes that do not touch each other, the last one in the text first. */
function randomEdits(next: () => number, text: string, count: number): Edit[] {
  const cuts = Array.from({ length: count * 2 }, () => pick(next, text.length + 1)).sort((a, b) => b - a);
  return Array.from({ length: count }, (_, i) => ({
    start: cuts[i * 2 + 1],
    end: cuts[i * 2],
    text: SNIPPETS[pick(next, SNIPPETS.length)],
  }));
}
test('Q-PER-1: many changes at once give the same as one after another', () => {
  const next = random(9);
  for (const { file, text } of cases) {
    for (const count of [1, 2, 5, 8, 30]) {
      const edits = randomEdits(next, text, count);
      const wanted = edits.reduce(
        (changed, edit) => changed.slice(0, edit.start) + edit.text + changed.slice(edit.end),
        text,
      );
      const doc = new CalDocument(text);
      doc.editAll(edits);
      expect(doc.text, file).toBe(wanted);
      expect(dump(doc.root), file).toBe(dump(new CalDocument(wanted).root));
    }
  }
});

/** The body of a function in a codeunit. */
const inFunction = (code: string) =>
  `OBJECT Codeunit 1 A\r\n{\r\n  CODE\r\n  {\r\n    PROCEDURE A@1();\r\n    BEGIN\r\n${code}\r\n    END;\r\n\r\n    BEGIN\r\n    END.\r\n  }\r\n}\r\n`;

test('Q-COR-3: damage that repeats does not make reading slow', () => {
  const texts: [string, string][] = [
    ['brackets behind an open comment', inFunction(`      { x\r\n      ${'[1]'.repeat(5000)} := 1;`)],
    ['comments in comments', inFunction('      { a { b }\r\n      x := 1;\r\n'.repeat(6000))],
    ['open comments', inFunction('BEGIN\r\n{\r\n'.repeat(20000))],
    [
      'functions with an open comment',
      inFunction('    END;\r\n\r\n    PROCEDURE B@2();\r\n    BEGIN\r\n      { x\r\n'.repeat(3000)),
    ],
    ['open brackets', `OBJECT Table 1 A\r\n{\r\n  PROPERTIES\r\n  {\r\n${'    x=[a;\r\n'.repeat(20000)}  }\r\n}\r\n`],
  ];
  for (const [what, text] of texts) {
    const started = performance.now();
    expectSound(new CalDocument(text), what);
    // Seconds, not milliseconds: before, each of these took from ten seconds to for ever.
    expect(performance.now() - started, what).toBeLessThan(4000);
  }
});

test('nothing nests without limit', () => {
  for (const code of [
    '('.repeat(50000),
    `x := ${'-'.repeat(50000)}1;`,
    'IF a THEN '.repeat(20000),
    'BEGIN '.repeat(20000),
    'x['.repeat(20000),
    'IF a THEN b ELSE '.repeat(20000),
    '{'.repeat(50000),
  ]) {
    expectReadable(inFunction(code), code.slice(0, 20));
  }
});

test('OBJ-053, F-HOV-2: a change in the second line of a property reaches the declaration of its field', () => {
  const doc = new CalDocument(
    `OBJECT Table 50000 A\r\n{\r\n  FIELDS\r\n  {\r\n    { 1   ;   ;Kind                ;Option        ;CaptionML=[DEU=Art;\r\n                                                              ENU=Kind];\r\n                                                   OptionString=[Motor,\r\n                                                                 Sail] }\r\n  }\r\n}\r\n`,
  );
  expect(declarations(doc)[0].fields[0].caption).toBe('Kind');
  for (const [from, to] of [
    ['ENU=Kind', 'ENU=Sort'],
    ['Sail', 'Wind'],
  ]) {
    const start = doc.text.indexOf(from);
    doc.edit({ start, end: start + from.length, text: to });
    expect(doc.lastParse).toBe('part');
  }
  const [field] = declarations(doc)[0].fields;
  expect([field.caption, field.options.replace(/\s+/g, '')]).toEqual(['Sort', 'Motor,Wind']);
});
test('Q-COR-3: a type may have any name', () => {
  const doc = new CalDocument(
    'OBJECT Codeunit 50000 A\r\n{\r\n  CODE\r\n  {\r\n    VAR\r\n      A@1 : Constructor;\r\n\r\n    PROCEDURE B@2();\r\n    BEGIN\r\n      A.B;\r\n      constructor::x;\r\n    END;\r\n\r\n    BEGIN\r\n    END.\r\n  }\r\n}\r\n',
  );
  expectFresh(doc, 'Constructor');
});
