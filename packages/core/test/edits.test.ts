// Q-COR-2, Q-COR-3, FMT-060: whatever is typed or broken, the tree covers the text, and reading a part gives the same as reading everything.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import {
  type Binding,
  CalDocument,
  K,
  Lines,
  Meanings,
  bindings,
  childrenOf,
  declarations,
  decode,
  detectEncoding,
  folds,
  outline,
  selections,
} from '../src/index.ts';
import { dump, walk } from './shape.ts';

const read = (f: string) => {
  const b = new Uint8Array(readFileSync(f));
  return decode(b, detectEncoding(b).encoding);
};
const list = (d: string): string[] =>
  existsSync(d)
    ? readdirSync(d, { withFileTypes: true, recursive: true })
        .filter((e) => e.isFile() && /\.txt$/i.test(e.name))
        .map((e) => join(e.parentPath, e.name))
        .sort()
    : [];
const cases = list('conformance').map((f) => [f, read(f)] as const);
const real = list('corpus/cal-open-library')
  .map((f) => [f, read(f)] as const)
  .filter(([, t]) => t.length > 500 && t.length < 30000);

/** Always the same numbers, so that a failure can be repeated. */
const random = (seed: number) => () => {
  // In integers throughout: with a product above 2^53 the numbers begin to repeat after a few thousand.
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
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

function sound(doc: CalDocument, where: string) {
  expect(doc.root.width, where).toBe(doc.text.length);
  for (const p of walk(doc)) {
    if (p.node.kind === K.Whitespace && /[^\s\x00-\x1f\ufeff]/.test(doc.slice(p))) {
      expect.fail(`${where}: text hidden as space: ${doc.slice(p)}`);
    }
  }
}
const NOWHERE = { object: () => undefined, named: () => undefined };
const words = (all: Iterable<Binding>) => [...all].map((b) => `${b.start} ${b.end} ${b.meaning.is}`).sort();
/** What is kept from before the change must be true after it, and names that are read one by one are the same as all together. */
function known(doc: CalDocument, where: string) {
  const fresh = new CalDocument(doc.text);
  const declared = declarations(fresh);
  expect(declarations(doc), where).toEqual(declared);
  const whole = [...childrenOf({ node: fresh.root, start: 0 })]
    .filter((p) => p.node.kind === K.ObjectDecl)
    .flatMap((p, i) => bindings(fresh, p, declared[i], NOWHERE));
  expect(words(new Meanings(doc, NOWHERE).between(0, doc.text.length)), where).toEqual(words(whole));
}
function change(rnd: () => number, text: string) {
  const start = Math.floor(rnd() * text.length);
  const kind = rnd();
  const end = kind < 0.4 ? start : Math.min(text.length, start + 1 + Math.floor(rnd() * (kind < 0.9 ? 4 : 200)));
  return { start, end, text: kind >= 0.4 && rnd() < 0.5 ? '' : SNIPPETS[Math.floor(rnd() * SNIPPETS.length)] };
}
function type(files: readonly (readonly [string, string])[], perFile: number, seed: number) {
  const rnd = random(seed);
  let parts = 0;
  let total = 0;
  for (const [file, text] of files) {
    const doc = new CalDocument(text);
    for (let i = 0; i < perFile; i++) {
      const e = change(rnd, doc.text);
      const before = doc.text;
      doc.edit(e);
      total++;
      if (doc.lastParse === 'part') {
        parts++;
        if (dump(doc.root) !== dump(new CalDocument(doc.text).root)) {
          expect.fail(
            `${file}: ${JSON.stringify(e)} at …${before.slice(Math.max(0, e.start - 60), e.start)}│${before.slice(e.start, e.end + 40)}…`,
          );
        }
      }
      sound(doc, `${file} ${JSON.stringify(e)}`);
      if (i % 6 === 0) {
        known(doc, `${file} ${JSON.stringify(e)}`);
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
  expect(type(cases, Number(process.env.EDITS ?? 60), Number(process.env.SEED ?? 1)).total).toBeGreaterThan(1000);
});
test.runIf(real.length)('typing in real objects', () => {
  const { parts, total } = type(real, Number(process.env.EDITS ?? 60) / 5, Number(process.env.SEED ?? 2));
  expect(parts / total).toBeGreaterThan(0.4);
});

test('a sign that breaks something, at every place of the awkward cases, and taken out again', () => {
  const same = (doc: CalDocument, what: () => string) => {
    if (doc.lastParse === 'part' && dump(doc.root) !== dump(new CalDocument(doc.text).root)) {
      expect.fail(what());
    }
  };
  let parts = 0;
  for (const id of ['FMT-022', 'FMT-032', 'FMT-034', 'DCL-030', 'PRP-007']) {
    for (const [file, text] of cases.filter(([f]) => f.includes(id))) {
      for (const sign of ["'", '{', '}', ']', 'END', '//']) {
        for (let at = 0; at <= text.length; at++) {
          const doc = new CalDocument(text);
          doc.edit({ start: at, end: at, text: sign });
          same(doc, () => `${file}: ${sign} put in at ${at}`);
          if (doc.lastParse === 'part') {
            parts++;
          }
          doc.edit({ start: at, end: at + sign.length, text: '' });
          same(doc, () => `${file}: ${sign} taken out at ${at}`);
        }
      }
    }
  }
  expect(parts).toBeGreaterThan(1000);
});

test('FMT-060: a part is not read alone when the text far behind it counts', () => {
  const fn = (name: string, body = 'x := 1;') =>
    `    PROCEDURE ${name}@1();\r\n    BEGIN\r\n      ${body}\r\n    END;\r\n\r\n`;
  const head = 'OBJECT Report 50000 A\r\n{\r\n';
  const end = '    BEGIN\r\n    END.\r\n  }\r\n';
  // The change makes A longer by exactly one function, and what stands behind the section was not understood.
  const equal = `${head}  CODE\r\n  {\r\n${[...'ABCDE'].map((n) => fn(n)).join('')}${end}  {\r\n    foo\r\n  }\r\n}\r\n`;
  const layout = `${head}  RDLDATA\r\n  {\r\n    abc\r\n  }\r\n  CODE\r\n  {\r\n${fn('A')}${fn('B')}${end}}\r\n`;
  // An ActionList that is not closed takes the space before the next section; a '}' there takes the line start from its name.
  const open =
    'OBJECT Page 50000 A\r\n{\r\n  PROPERTIES\r\n  {\r\n    SourceTable=Table18;\r\n    ActionList=ACTIONS\r\n    {\r\n      { 1   ;0   ;ActionContainer;\r\n                  Name=x }\r\n  CONTROLS\r\n  {\r\n    { 1   ;0   ;Container ;\r\n                ContainerType=ContentArea }\r\n\r\n  }\r\n  CODE\r\n  {\r\n\r\n    BEGIN\r\n    END.\r\n  }\r\n}\r\n';
  // Whether the first layout reaches to the mark depends on a line far behind it.
  const marks = `${head}  RDLDATA\r\n  {\r\n    x\r\n  }\r\n  CODE\r\n  {\r\n${fn('A', '{\r\nOBJECT Table 18\r\n      }')}${end}  RDLDATA\r\n  {\r\n    y\r\n    END_OF_RDLDATA\r\n  }\r\n}\r\n`;
  const tries: [string, number, string][] = [
    [equal, equal.indexOf('1;'), ' ( '.padEnd(fn('A').length)],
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
  for (const [text, at, what] of tries) {
    const doc = new CalDocument(text);
    const before = dump(doc.root);
    doc.edit({ start: at, end: at, text: what });
    expect(dump(doc.root), what).toBe(dump(new CalDocument(doc.text).root));
    doc.edit({ start: at, end: at + what.length, text: '' });
    expect(dump(doc.root), `without ${what}`).toBe(before);
  }
});

test('Q-PER-1: line starts follow an edit as if everything was read again', () => {
  const rnd = random(5);
  const pieces = ['\r', '\n', '\r\n', 'a', '', 'b\r\nc', '\n\r'];
  for (let round = 0; round < 300; round++) {
    let text = Array.from({ length: 12 }, () => pieces[Math.floor(rnd() * pieces.length)]).join('');
    const lines = new Lines(text);
    for (let i = 0; i < 10; i++) {
      const start = Math.floor(rnd() * (text.length + 1));
      const end = Math.min(text.length, start + Math.floor(rnd() * 4));
      const what = pieces[Math.floor(rnd() * pieces.length)];
      const before = text;
      text = text.slice(0, start) + what + text.slice(end);
      lines.edit(start, end, what.length, text);
      const all = (l: Lines) => Array.from({ length: l.count + 1 }, (_, n) => l.start(n));
      expect(all(lines), JSON.stringify([before, start, end, what])).toEqual(all(new Lines(text)));
    }
  }
});

test('half a file, missing lines, shuffled lines', () => {
  const rnd = random(3);
  for (const [file, text] of [...cases, ...real.slice(0, 40)]) {
    const lines = text.split('\r\n');
    const variants = [
      text.slice(0, text.length / 2),
      text.slice(text.length / 2),
      lines.filter((_, i) => i % 5).join('\r\n'),
      lines.flatMap((l) => (rnd() < 0.1 ? [l, '§$ } ] %&'] : [l])).join('\r\n'),
      [...lines].sort(() => rnd() - 0.5).join('\r\n'),
      text + text,
    ];
    for (const [i, v] of variants.entries()) {
      const doc = new CalDocument(v);
      sound(doc, `${file} variant ${i}`);
      outline(doc);
      folds(doc, new Lines(v));
      selections(doc, v.length >> 1);
    }
  }
});

test('A9: without any single token, the functions after the damage stay the same', () => {
  const [, text] = cases.find(([f]) => f.includes('DCL-030'))!;
  const doc = new CalDocument(text);
  const functions = [...walk(doc)].filter((p) => p.node.kind === K.Function);
  const last = functions.at(-1)!;
  const wanted = dump(last.node);
  let checked = 0;
  for (const p of walk(doc)) {
    if (
      p.node.children ||
      p.node.kind <= K.BlockComment ||
      p.start < functions[0].start ||
      p.start >= functions[1].start ||
      !p.node.width
    ) {
      continue;
    }
    const broken = new CalDocument(text.slice(0, p.start) + text.slice(p.start + p.node.width));
    const now = [...walk(broken)].filter((q) => q.node.kind === K.Function).at(-1);
    expect(now && dump(now.node), `without ${doc.slice(p)}`).toBe(wanted);
    checked++;
  }
  expect(checked).toBeGreaterThan(30);
});

// Three entries each; nothing that is missing in the first may reach the third, or hide the second.
const OPEN = 'OBJECT KIND 1 A\r\n{\r\n  SECTION\r\n  {\r\n';
const guid = (n: number) => `[{${String(n).repeat(8)}-0000-0000-0000-000000000000}]`;
const ENTRIES: [string, string, (n: number, name: string) => string][] = [
  [
    'Page',
    'CONTROLS',
    (n, name) =>
      `    { ${n}   ;0   ;Field     ;\r\n                Name=${name};\r\n                CaptionML=[DEU=Eins;\r\n                           ENU=${name}];\r\n                SourceExpr=a + b;\r\n                OnValidate=BEGIN\r\n                             IF a THEN\r\n                               x := F(1);\r\n                           END;\r\n                            }\r\n\r\n`,
  ],
  [
    'Table',
    'FIELDS',
    (n, name) =>
      `    { ${n}   ;   ;${name.padEnd(20)};Code20        ;TableRelation=IF (Type=CONST(Item)) Item.No. WHERE (No.=FIELD(No.))\r\n                                                                 ELSE X;\r\n                                                   OnValidate=VAR\r\n                                                                a@1000 : Integer;\r\n                                                              BEGIN\r\n                                                                a := 1;\r\n                                                              END;\r\n\r\n                                                   CaptionML=[ENU=One;DEU=Eins] }\r\n`,
  ],
  [
    'MenuSuite',
    'MENUNODES',
    (n, name) =>
      `    {                ;${guid(n)} ;Name=${name};\r\n                                  MemberOfMenu=${guid(8)};\r\n                                  RunObjectType=Page }\r\n`,
  ],
];
test.each(ENTRIES)(
  'A9: without any single token of a %s entry, the entries after it stay the same',
  (kind, section, entry) => {
    const text = `${OPEN.replace('KIND', kind).replace('SECTION', section)}${entry(1, 'First')}${entry(2, 'Second')}${entry(3, 'Third')}  }\r\n  CODE\r\n  {\r\n\r\n    BEGIN\r\n    END.\r\n  }\r\n}\r\n`;
    const doc = new CalDocument(text);
    const of = (d: CalDocument) => [...walk(d)].filter((p) => p.node.kind === K.Entry);
    expect(doc.problems()).toEqual([]);
    const [one, two, three] = of(doc);
    // A GUID without its '[' is still read as one, so that sign is not asked for.
    // The ';' before END can be left out (STM-001), and without the one between two languages both are one text.
    const many: string[] = [];
    const silent: string[] = [];
    for (const p of walk(doc)) {
      if (
        p.node.children ||
        p.node.kind <= K.BlockComment ||
        p.start < one.start ||
        p.start >= two.start ||
        !p.node.width
      ) {
        continue;
      }
      const broken = new CalDocument(text.slice(0, p.start) + text.slice(p.start + p.node.width));
      const now = of(broken).map((e) => dump(e.node));
      const what = `${JSON.stringify(doc.slice(p))} at ${p.start - one.start}`;
      expect(now.at(-1), `without ${what}, the third`).toBe(dump(three.node));
      expect(now.at(-2), `without ${what}, the second`).toBe(dump(two.node));
      expect([...walk(broken)].filter((q) => q.node.kind === K.SectionName).length, what).toBe(2);
      if (broken.problems().length > 1) {
        many.push(`${what}: ${broken.problems().map((q) => q.code)}`);
      }
      if (
        !broken.problems().length &&
        /^[{}\]();]$/.test(doc.slice(p)) &&
        !/^;\s*(?:ENU=|DEU=|END;)/.test(text.slice(p.start))
      ) {
        silent.push(what);
      }
    }
    expect(many, 'more than one error for one mistake').toEqual([]);
    expect(silent, 'a missing sign without an error').toEqual([]);
  },
);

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

test('Q-PER-1: many changes at once give the same as one after another', () => {
  const rnd = random(9);
  for (const [file, text] of cases) {
    for (const count of [1, 2, 5, 8, 30]) {
      const cuts = Array.from({ length: count * 2 }, () => Math.floor(rnd() * (text.length + 1))).sort((a, b) => b - a);
      const edits = Array.from({ length: count }, (_, i) => ({
        start: cuts[i * 2 + 1],
        end: cuts[i * 2],
        text: SNIPPETS[Math.floor(rnd() * SNIPPETS.length)],
      }));
      let wanted = text;
      for (const e of edits) {
        wanted = [wanted.slice(0, e.start), e.text, wanted.slice(e.end)].join('');
      }
      const doc = new CalDocument(text);
      doc.editAll(edits);
      expect(doc.text, file).toBe(wanted);
      expect(dump(doc.root), file).toBe(dump(new CalDocument(wanted).root));
    }
  }
});

test('Q-COR-3: damage that repeats does not make reading slow', () => {
  const code = (s: string) =>
    `OBJECT Codeunit 1 A\r\n{\r\n  CODE\r\n  {\r\n    PROCEDURE A@1();\r\n    BEGIN\r\n${s}\r\n    END;\r\n\r\n    BEGIN\r\n    END.\r\n  }\r\n}\r\n`;
  const texts: [string, string][] = [
    ['brackets behind an open comment', code(`      { x\r\n      ${'[1]'.repeat(5000)} := 1;`)],
    ['comments in comments', code('      { a { b }\r\n      x := 1;\r\n'.repeat(6000))],
    ['open comments', code('BEGIN\r\n{\r\n'.repeat(20000))],
    [
      'functions with an open comment',
      code('    END;\r\n\r\n    PROCEDURE B@2();\r\n    BEGIN\r\n      { x\r\n'.repeat(3000)),
    ],
    ['open brackets', `OBJECT Table 1 A\r\n{\r\n  PROPERTIES\r\n  {\r\n${'    x=[a;\r\n'.repeat(20000)}  }\r\n}\r\n`],
  ];
  for (const [what, text] of texts) {
    const start = performance.now();
    sound(new CalDocument(text), what);
    // Seconds, not milliseconds: before, each of these took from ten seconds to for ever.
    expect(performance.now() - start, what).toBeLessThan(4000);
  }
});

test('nothing nests without limit', () => {
  const wrap = (s: string) =>
    `OBJECT Codeunit 1 A\r\n{\r\n  CODE\r\n  {\r\n    PROCEDURE A@1();\r\n    BEGIN\r\n${s}\r\n    END;\r\n\r\n    BEGIN\r\n    END.\r\n  }\r\n}\r\n`;
  for (const s of [
    '('.repeat(50000),
    'x := ' + '-'.repeat(50000) + '1;',
    'IF a THEN '.repeat(20000),
    'BEGIN '.repeat(20000),
    'x['.repeat(20000),
    'IF a THEN b ELSE '.repeat(20000),
    '{'.repeat(50000),
  ]) {
    const doc = new CalDocument(wrap(s));
    sound(doc, s.slice(0, 20));
    outline(doc);
    folds(doc, new Lines(doc.text));
    selections(doc, doc.text.length >> 1);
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
  const [f] = declarations(doc)[0].fields;
  expect([f.caption, f.options.replace(/\s+/g, '')]).toEqual(['Sort', '[Motor,Wind]'.replace(/[[\]]/g, '')]);
});
test('Q-COR-3: a type may have any name', () => {
  const doc = new CalDocument(
    'OBJECT Codeunit 50000 A\r\n{\r\n  CODE\r\n  {\r\n    VAR\r\n      A@1 : Constructor;\r\n\r\n    PROCEDURE B@2();\r\n    BEGIN\r\n      A.B;\r\n      constructor::x;\r\n    END;\r\n\r\n    BEGIN\r\n    END.\r\n  }\r\n}\r\n',
  );
  known(doc, 'Constructor');
});
