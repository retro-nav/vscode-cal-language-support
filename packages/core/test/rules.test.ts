// The rule file of a project: what it says, what is wrong with it, and where each rule counts (specs/005: E1 to E4).
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import {
  CalDocument,
  FilePattern,
  Meanings,
  type RuleFile,
  type RuleSettings,
  everyRule,
  familyNames,
  familyOf,
  isNormalInTests,
  isRuleCode,
  newRuleFile,
  numberRanges,
  pathParts,
  problemsToReport,
  readRuleFile,
  reportedProblems,
  ruleCodes,
  usualLimit,
} from '../src/index.ts';
import { MOST_GROWTH, growth } from './growth.ts';

/** What the file says; a mistake in it fails the test. */
function read(text: string): RuleFile {
  const result = readRuleFile(text);
  if (!('file' in result)) {
    throw new Error(result.mistakes.map(({ message }) => message).join('\n'));
  }
  return result.file;
}
/** The words that are marked, and why. */
function mistakesIn(text: string): [string, string][] {
  const result = readRuleFile(text);
  return 'file' in result
    ? []
    : result.mistakes.map(({ start, end, message }) => [text.slice(start, end), message] as [string, string]);
}

const COMMITS = `    PROCEDURE Go@1();
    BEGIN
      REPEAT
        COMMIT;
      UNTIL FALSE;
    END;
`;
const codeunit = (id: number) => `OBJECT Codeunit ${id} Case
{
  CODE
  {
${COMMITS}
    BEGIN
    END.
  }
}
`;
const LOOP = 'REPEAT COMMIT; UNTIL FALSE;';
const field = (id: number) => `    { ${id};   ;F${id}                ;Integer       ;OnValidate=BEGIN
                                                                ${LOOP}
                                                              END;
                                                               }
`;
const table = (id: number, ...fields: number[]) => `OBJECT Table ${id} Case
{
  FIELDS
  {
${fields.map(field).join('')}  }
  CODE
  {
${COMMITS}
    BEGIN
    END.
  }
}
`;
/** The severities of `COMMIT` in a loop, in the order of the text. */
function judged(text: string, rules: RuleSettings | undefined): (string | undefined)[] {
  const doc = new CalDocument(text);
  const meanings = new Meanings(doc, { object: () => undefined, named: () => undefined });
  return [...problemsToReport(doc, meanings, { rules })]
    .flat()
    .filter(({ code }) => code === 'commit-in-loop')
    .sort((a, b) => a.start - b.start)
    .map(({ severity }) => severity);
}
const settings = (text: string): RuleSettings => {
  const { rules, numberRanges: own } = read(text);
  return { rules, ownNumbers: numberRanges(own) };
};

test('E1, F-RUL-1: without a rule file no rule counts, and with an empty one every rule does', () => {
  expect(judged(codeunit(50000), undefined)).toEqual([]);
  expect(judged(codeunit(50000), settings('{}'))).toEqual(['hint']);
});

test('F-RUL-1: the rules are what compiles and may still be wrong; what C/SIDE refuses is none', () => {
  expect(ruleCodes).toHaveLength(39);
  for (const code of ['unknown-name', 'unused-variable', 'unreachable-code', 'obsolete-name', 'incomplete-silencing']) {
    expect(Object.keys(reportedProblems)).toContain(code);
    expect(isRuleCode(code), code).toBe(false);
  }
  expect(isNormalInTests('commit-in-loop')).toBe(true);
});

test.each<[string, string, (string | undefined)[]]>([
  ['off', '"off"', []],
  ['an error', '"error"', ['error', 'error']],
  ['only in codeunits', '{ "objectTypes": ["codeunit"] }', ['hint']],
  ['only in some numbers', '{ "numberRanges": ["50000..59999"], "severity": "warning" }', ['warning']],
  ['only one number', '{ "numberRanges": ["18"] }', ['hint']],
  ['nowhere', '{ "numberRanges": ["2"] }', []],
])('E2, F-RUL-2: a rule that is %s', (_, setting, wanted) => {
  const text = codeunit(50000) + table(18, 1);
  // The field of table 18 has the same loop as its function, so this looks at the functions alone.
  const withoutField = text.replace(LOOP, '');
  expect(judged(withoutField, settings(`{ "rules": { "commit-in-loop": ${setting} } }`))).toEqual(wanted);
});

test.each<[string, string, (string | undefined)[]]>([
  ['off', '"cal:transactions": "off"', []],
  ['an error', '"cal:transactions": "error"', ['error', 'error']],
  ['off, but for the rule', '"cal:transactions": "off", "commit-in-loop": "warning"', ['warning', 'warning']],
  ['off, but for the rule before it', '"commit-in-loop": "warning", "cal:transactions": "off"', ['warning', 'warning']],
  ['on, but for the rule', '"commit-in-loop": "off", "cal:transactions": "error"', []],
  [
    'limited, and the rule says how serious',
    '"cal:transactions": { "objectTypes": ["Table"] }, "commit-in-loop": "error"',
    ['error'],
  ],
  [
    'off, and the rule is limited',
    '"cal:transactions": "off", "commit-in-loop": { "objectTypes": ["Table"] }',
    ['hint'],
  ],
  ['another one', '"ms:design": "off"', ['hint', 'hint']],
])('H4, F-RUL-7: a family that is %s', (_, rules, wanted) => {
  const text = codeunit(50000) + table(18, 1).replace(LOOP, '');
  expect(judged(text, settings(`{ "rules": { ${rules} } }`))).toEqual(wanted);
});

test('F-RUL-7: every rule has a family, and no family is empty', () => {
  expect([...new Set(ruleCodes.map(familyOf))].sort()).toEqual([...familyNames].sort());
});

test('F-RUL-2: only what is ours is judged, also a field of ours in the table of somebody else', () => {
  const own = settings('{ "numberRanges": ["50000..50099"] }');
  expect(judged(codeunit(50000), own)).toEqual(['hint']);
  expect(judged(codeunit(80), own)).toEqual([]);
  expect(judged(table(18, 1, 50001, 2), own)).toEqual(['hint']);
  expect(judged(table(18, 1, 2), own)).toEqual([]);
  expect(judged(table(50000, 1, 2), own)).toHaveLength(3);
  const ofRule = settings(`{ "rules": { "commit-in-loop": { "numberRanges": ["50000..50099"] } } }`);
  expect(judged(table(18, 1, 50001, 2), ofRule)).toEqual(['hint']);
});

test('F-RUL-2: the file also says what else both sides have to know, and may explain itself', () => {
  expect(
    read(`\ufeff// ours
{
  "$schema": "x", /* the numbers */ "numberRanges": ["50000..59999", " 70000 "],
  "tests": { "numberRanges": ["90000"], "versionTags": ["HARTEST"] },
  "encoding": "cp850", "completeWorkspace": true
} // end`),
  ).toEqual({
    numberRanges: ['50000..59999', ' 70000 '],
    tests: { numberRanges: ['90000'], versionTags: ['HARTEST'] },
    encoding: 'cp850',
    completeWorkspace: true,
    rules: {},
  });
});

test.each<[string, string, RegExp]>([
  ['{ "rules": { "comit-in-loop": "off" } }', '"comit-in-loop"', /no rule 'comit-in-loop'/],
  ['{ "rules": { "unknown-name": "off" } }', '"unknown-name"', /no rule/],
  ['{ "rules": { "toString": "off" } }', '"toString"', /no rule/],
  ['{ "rules": { "commit-in-loop": { "level": "error" } } }', '"level"', /severity, objectTypes, numberRanges/],
  ['{ "rules": { "ms:desing": "off" } }', '"ms:desing"', /no family 'ms:desing'.*ms:design/],
  ['{ "rules": { "ms": "off" } }', '"ms"', /no rule 'ms'/],
  ['{ "rules": { "ms:design": "Off" } }', '"Off"', /"off", "error", "warning", "hint"/],
  ['{ "rules": { "ms:design": { "limit": 3 } } }', '"limit"', /severity, objectTypes, numberRanges\./],
  ['{ "rules": { "commit-in-loop": { "limit": 3 } } }', '"limit"', /severity, objectTypes, numberRanges\./],
  ['{ "rules": { "complex-function": { "limit": 0 } } }', '0', /from 1 on/],
  ['{ "rules": { "complex-function": { "limit": 2.5 } } }', '2.5', /whole number/],
  ['{ "rules": { "complex-function": { "limit": "many" } } }', '"many"', /whole number/],
  ['{ "rules": { "complex-function": { "limits": 3 } } }', '"limits"', /numberRanges, limit/],
  ['{ "rules": { "commit-in-loop": "Error" } }', '"Error"', /"off", "error", "warning", "hint"/],
  ['{ "rules": { "commit-in-loop": { "severity": "off" } } }', '"off"', /"error", "warning", "hint"/],
  ['{ "rules": { "commit-in-loop": false } }', 'false', /"off"/],
  ['{ "rules": { "commit-in-loop": { "numberRanges": ["5000.."] } } }', '"5000.."', /two with \.\./],
  ['{ "rules": { "commit-in-loop": { "numberRanges": [] } } }', '[]', /at least one/],
  ['{ "rules": { "commit-in-loop": { "objectTypes": ["Class"] } } }', '"Class"', /Codeunit/],
  ['{ "rules": { "commit-in-loop": "off", "commit-in-loop": "error" } }', '"commit-in-loop"', /twice/],
  ['{ "numberRanges": ["1", "60000..50000"] }', '"60000..50000"', /smaller one first/],
  ['{ "numberRanges": [50000] }', '50000', /in quotes/],
  ['{ "numberRanges": "50000" }', '"50000"', /square brackets/],
  ['{ "tests": { "versionTags": ["a,b"] } }', '"a,b"', /without commas/],
  ['{ "encoding": "850" }', '"850"', /"cp850"/],
  ['{ "completeWorkspace": "yes" }', '"yes"', /true or false/],
  ['{ "rule": {} }', '"rule"', /rules/],
  ['[]', '[]', /braces/],
  ['{ "languages": [] }', '[]', /no text lacks/],
  ['{ "languages": ["ENU", "enu"] }', '"enu"', /three capital letters/],
  ['{ "languages": ["ENU", "DEU", "ENU"] }', '"ENU"', /twice/],
  ['{ "languages": ["ENU", 1] }', '1', /three capital letters/],
  ['{ "languages": "ENU" }', '"ENU"', /square brackets/],
  ['{ "files": [] }', '[]', /every folder/],
  ['{ "files": 1 }', '1', /in quotes/],
  ['{ "files": ["Objects", 1] }', '1', /in quotes/],
  ['{ "files": "Objects\\*.cal" }', '"Objects\\*.cal"', /between folders/],
  ['{ "files": "Objects\\\\*.cal" }', '"Objects\\\\*.cal"', /Write \//],
  ['{ "files": "Objects\\nav" }', '"Objects\\nav"', /Write \//],
  ['{ "files": "../Objects" }', '"../Objects"', /outside/],
  ['{ "files": "C:/Objects" }', '"C:/Objects"', /outside/],
  ['{ "files": "!Old" }', '"!Old"', /left out/],
  ['{ "files": "*.{cal,txt}" }', '"*.{cal,txt}"', /several patterns/],
  ['{ "files": "Objects**" }', '"Objects**"', /alone/],
  ['{ "files": "Objects/*.al" }', '"Objects/*.al"', /\.al are never/],
  ['{ "files": " " }', '" "', /folder or a pattern/],
  ['', '', /missing/],
  ['{ "rules": {', '{', /name in quotes/],
  ['{ "encoding": cp850 }', 'cp850', /neither/],
  ['{ "encoding": "cp850" "tests": {} }', '"', /',' or '}'/],
  ['{ "encoding": "cp850", }', '}', /between ',' and '}'/],
  ['{ "encoding" "cp850" }', '"', /':'/],
  ['{ "encoding: 1 }', '"', /no end/],
  ['{} {}', '{', /Nothing may follow/],
  ['['.repeat(100_000), '[', /too deep/],
])('E3, F-RUL-2: a mistake is marked at its place: %.70s', (text, marked, message) => {
  expect(mistakesIn(text)).toEqual([[marked, expect.stringMatching(message)]]);
});

test('E3: every mistake is found, and a file with one says nothing at all', () => {
  const text = '{ "encoding": "x", "rules": { "a": "off", "commit-in-loop": "b" } }';
  expect(mistakesIn(text).map(([marked]) => marked)).toEqual(['"x"', '"a"', '"b"']);
  expect(readRuleFile(text)).not.toHaveProperty('file');
});

const PATHS = [
  'a.cal',
  'Objects/COD1.CAL',
  'Objects/t1.txt',
  'Objects/Sales/COD2.cal',
  'Objects2/b.cal',
  'x/Objects/c.cal',
];
test.each<[string, string[]]>([
  ['Objects/*.cal', ['Objects/COD1.CAL']],
  ['Objects/**/*.cal', ['Objects/COD1.CAL', 'Objects/Sales/COD2.cal']],
  ['objects', ['Objects/COD1.CAL', 'Objects/t1.txt', 'Objects/Sales/COD2.cal']],
  ['./Objects/', ['Objects/COD1.CAL', 'Objects/t1.txt', 'Objects/Sales/COD2.cal']],
  ['Objects/*', ['Objects/COD1.CAL', 'Objects/t1.txt']],
  ['Objects/**', ['Objects/COD1.CAL', 'Objects/t1.txt', 'Objects/Sales/COD2.cal']],
  ['**/Objects/*.cal', ['Objects/COD1.CAL', 'x/Objects/c.cal']],
  ['Objects/COD?.cal', ['Objects/COD1.CAL']],
  ['Objects/COD1.cal', ['Objects/COD1.CAL']],
  ['Objects/*/', ['Objects/Sales/COD2.cal']],
  ['Objects/*/*.cal', ['Objects/Sales/COD2.cal']],
  ['Objects/Sales*', []],
  ['*.cal', ['a.cal']],
  ['.', PATHS],
  ['Object', []],
])('F-RUL-2: the files of "%s"', (pattern, wanted) => {
  expect(read(JSON.stringify({ files: pattern })).files?.map((written) => written.pattern)).toEqual([pattern]);
  expect(PATHS.filter((path) => new FilePattern(pattern).fits(pathParts(path)))).toEqual(wanted);
});

test.each<[string, string[]]>([
  ['Objects/*.cal', ['', 'Objects']],
  ['Objects', ['', 'Objects', 'Objects/Sales']],
  ['Objects/*/', ['', 'Objects', 'Objects/Sales']],
  ['**/Objects/*.cal', ['', 'Objects', 'Objects/Sales', 'Old']],
  ['*.cal', ['']],
])('F-WSP-4: the folders that files of "%s" may be in', (pattern, wanted) => {
  const folders = ['', 'Objects', 'Objects/Sales', 'Old'];
  expect(folders.filter((folder) => new FilePattern(pattern).mayFitIn(pathParts(folder)))).toEqual(wanted);
});

test('Q-COR-3: a pattern of many wildcards takes no time', () => {
  const start = performance.now();
  expect(
    new FilePattern(`${'**/a/'.repeat(12)}${'*a'.repeat(20)}*.cal`).fits(
      pathParts(`${'a/'.repeat(40)}${'a'.repeat(60)}`),
    ),
  ).toBe(false);
  expect(performance.now() - start).toBeLessThan(1000);
});

test('Q-COR-4: signs in names of files mean themselves, and letters may be written in two ways', () => {
  expect(
    new FilePattern('Gr\u00f6\u00dfe (100%) [a]+$/*.cal').fits(pathParts('Gro\u0308\u00dfe (100%) [a]+$/x.cal')),
  ).toBe(true);
  expect(new FilePattern('a.cal').fits(['abcal'])).toBe(false);
});

test('E4, F-RUL-3: a new file names every rule, and finds what an empty one finds', () => {
  const text = newRuleFile({});
  expect(Object.keys(read(text).rules).sort()).toEqual([...ruleCodes].sort());
  const all = codeunit(50000) + table(18, 1);
  expect(judged(all, settings(text))).toEqual(judged(all, settings('{}')));
  for (const code of ruleCodes) {
    const { look } = reportedProblems[code];
    const limit = usualLimit(code);
    expect(read(text).rules[code], code).toEqual({ severity: look, ...(limit && { limit }) });
  }
});

test('E4, F-RUL-3: a new file keeps what is set now, and leaves out what nobody can read', () => {
  const kept = { numberRanges: ['50000..59999'], versionTags: ['HAR"TEST'] };
  const file = read(
    newRuleFile({
      encoding: 'cp852',
      completeWorkspace: true,
      numberRanges: ['50000..59999', '5..1', 7],
      tests: { numberRanges: ['x'], versionTags: [...kept.versionTags, ' ', 'a,b'] },
    }),
  );
  expect(file).toMatchObject({
    encoding: 'cp852',
    completeWorkspace: true,
    numberRanges: kept.numberRanges,
    tests: { numberRanges: [], versionTags: kept.versionTags },
  });
  expect(read(newRuleFile({ encoding: 'latin1', numberRanges: 'x' }))).toMatchObject({ encoding: 'auto' });
});

test('F-RUL-2: the names and values of the file are those of the settings', () => {
  const { configuration } = JSON.parse(readFileSync('packages/client/package.json', 'utf8')).contributes;
  const { properties } = configuration[0];
  for (const encoding of properties['cal.encoding'].enum) {
    expect(read(`{ "encoding": "${encoding}" }`)).toMatchObject({ encoding });
  }
  for (const setting of [
    'cal.numberRanges',
    'cal.completeWorkspace',
    'cal.tests.numberRanges',
    'cal.tests.versionTags',
  ]) {
    expect(Object.keys(properties)).toContain(setting);
  }
});

const silenced = (comment: string, code: string, id = 50000) => `OBJECT Codeunit ${id} Case
{
  CODE
  {
    PROCEDURE Go@1();
    BEGIN
      ${comment}
      ${code}
    END;

    BEGIN
    END.
  }
}
`;
/** What is said about the comment itself. */
function saidAbout(text: string, rules?: RuleSettings) {
  const doc = new CalDocument(text);
  const meanings = new Meanings(doc, { object: () => undefined, named: () => undefined });
  return [...problemsToReport(doc, meanings, { rules })]
    .flat()
    .filter(({ code }) => code === 'useless-silencing')
    .map(({ start, end, details, severity }) => [text.slice(start, end), details?.[0], severity]);
}

test('FMT-061: a comment that silences nothing any more is a hint, where the rules count', () => {
  const comment = '// cal-off commit-in-loop, unknown-name: old habits';
  const all: RuleSettings = { ownNumbers: [], rules: {} };
  expect(saidAbout(silenced(comment, 'EXIT;'), all)).toEqual([[comment, 'commit-in-loop, unknown-name', 'hint']]);
  expect(saidAbout(silenced(comment, LOOP), all)).toEqual([[comment, 'unknown-name', 'hint']]);
  expect(saidAbout(silenced(comment, `${LOOP} Nowhere := 1;`), all)).toEqual([]);
  expect(saidAbout(silenced(comment, 'EXIT;'))).toEqual([]);
});

test('E3, G14: a language that nobody can read is marked once, however often it stands there', () => {
  for (const [text, count] of [
    ['["enu", "enu"]', 2],
    ['[1, ""]', 2],
  ] as const) {
    const mistakes = mistakesIn(`{ "languages": ${text} }`);
    expect(mistakes).toHaveLength(count);
    expect(mistakes.every(([, message]) => message.includes('three capital letters'))).toBe(true);
  }
});

test('FMT-061, SEM-094, SEM-100: whether a local function is used depends on the whole object, and so does the comment that silences it', () => {
  const all: RuleSettings = { ownNumbers: [], rules: {} };
  const other = (table: string) => `
    PROCEDURE Other@2();
    VAR
      Boat@1000 : Record ${table};
    BEGIN
      WITH Boat DO
        Go;
    END;

    BEGIN
    END.`;
  const text = silenced('// cal-off unused-local-function: kept', 'EXIT;').replace('PROCEDURE', 'LOCAL PROCEDURE');
  expect(saidAbout(text, all)).toEqual([]);
  expect(saidAbout(text.replace('\n    BEGIN\n    END.', other('60000')), all)).toEqual([]);
});

test('SEM-093, SEM-094, RES-033: nothing is faded when text stands outside of every object, as behind a brace too many', () => {
  const text = `OBJECT Codeunit 50000 Quay
{
  CODE
  {
    VAR
      Counter@1000 : Integer;

    LOCAL PROCEDURE Helper@1();
    BEGIN
    END;
  }
}
    PROCEDURE Go@2();
    BEGIN
      Counter := 1;
      Helper;
    END;

    BEGIN
    END.
  }
}
`;
  const doc = new CalDocument(text);
  const found = [
    ...problemsToReport(doc, new Meanings(doc, { object: () => undefined, named: () => undefined })),
  ].flat();
  expect(found.filter(({ code }) => code.startsWith('unused'))).toEqual([]);
});

test('Q-PER-4: a name that stands in thousands of texts takes no long step', () => {
  const look = (count: number) => {
    const messages = "      MESSAGE('Item');\n".repeat(count);
    const text = silenced('', messages).replace('  {\n    PROC', '  {\n    VAR\n      Item@1 : Integer;\n\n    PROC');
    const doc = new CalDocument(text);
    const meanings = new Meanings(doc, { object: () => undefined, named: () => undefined });
    expect([...problemsToReport(doc, meanings)].flat().map(({ code }) => code)).toEqual(['unused-global']);
  };
  expect(growth(look, 1500)).toBeLessThan(MOST_GROWTH);
});

test('Q-PER-4: reading a relation looks no further than its property', () => {
  const read = (count: number) => {
    const fields = Array.from(
      { length: count },
      (_, i) => `    { ${i + 1};   ;Field${i + 1};Code20;TableRelation=Item }\n`,
    );
    const text = `OBJECT Table 50000 Quay\n{\n  PROPERTIES\n  {\n  }\n  FIELDS\n  {\n${fields.join('')}  }\n}\n`;
    expect(new CalDocument(text).problems()).toEqual([]);
  };
  expect(growth(read, 500)).toBeLessThan(MOST_GROWTH);
});

test('FMT-061, F-TRN-1: a comment does not silence a missing translation; {Locked} does', () => {
  const text = silenced('// cal-off missing-translation: why', 'MESSAGE(Sunk);').replace(
    'Go@1();',
    "Go@1();\n    VAR\n      Sunk@1000 : TextConst 'ENU=The boat has sunk.';",
  );
  const doc = new CalDocument(text);
  const meanings = new Meanings(doc, { object: () => undefined, named: () => undefined });
  const found = [...problemsToReport(doc, meanings, { rules: everyRule, languages: ['ENU', 'DEU'] })].flat();
  expect(found.map(({ code }) => code).sort()).toEqual(['cannot-be-silenced', 'missing-translation']);
});

test('FMT-061, SEM-100: nothing is said where nobody can know whether the comment is needed', () => {
  const comment = '// cal-off commit-in-loop: why';
  const off: RuleSettings = { ownNumbers: [], rules: { 'commit-in-loop': 'off' } };
  expect(saidAbout(silenced(comment, 'EXIT;'), off)).toEqual([]);
  const elsewhere: RuleSettings = {
    ownNumbers: [],
    rules: { 'commit-in-loop': { numbers: numberRanges(['60000..60010']) } },
  };
  expect(saidAbout(silenced(comment, 'EXIT;'), elsewhere)).toEqual([]);
  const all: RuleSettings = { ownNumbers: [], rules: {} };
  expect(saidAbout(silenced(comment, 'IF TRUE EXIT;'), all)).toEqual([]);
  expect(saidAbout(silenced(comment, 'EXIT;', 130001), all)).toEqual([]);
  expect(saidAbout(silenced('// cal-off commit-in-loop', 'EXIT;'), all)).toEqual([]);
});

test('FMT-061, SEM-100: a comment is not called useless where another object is missing or a syntax error hides something', () => {
  const all: RuleSettings = { ownNumbers: [], rules: {} };
  const withVariable = (variable: string, comment: string, code: string) =>
    silenced(comment, code).replace('Go@1();', `Go@1();\n    VAR\n      ${variable};`);
  for (const text of [
    withVariable('R@1000 : Record 18', '// cal-off too-many-key-values: a', 'R.GET(1,2,3);'),
    withVariable('R@1000 : Record 18', '// cal-off unknown-name: a', 'R.VALIDATE(Foo);'),
    withVariable('R@1000 : Record 50099', '// cal-off obsolete-name: a', 'CLEAR(R);'),
    withVariable('C@1000 : Codeunit 90', '// cal-off too-few-arguments: a', 'C.Run2(1);'),
    silenced('// cal-off unknown-name: a', 'Foo := 1;').replace(
      '  {\n    PROC',
      '  {\n    VAR\n      X@1 : ;;; Integer;\n\n    PROC',
    ),
  ]) {
    expect(saidAbout(text, all), text).toEqual([]);
  }
  expect(saidAbout(withVariable('I@1000 : Integer', '// cal-off unknown-name: a', 'I := 1;'), all)).toHaveLength(1);
});

const ignoring = '// cal-ignore-rule commit-in-loop';
const all: RuleSettings = { ownNumbers: [], rules: {} };

function commitsShown(text: string): number {
  const doc = new CalDocument(text);
  const meanings = new Meanings(doc, { object: () => undefined, named: () => undefined });
  return [...problemsToReport(doc, meanings, { rules: all })].flat().filter(({ code }) => code === 'commit-in-loop')
    .length;
}

test('F-RUL-11, FMT-061: a rule is ignored on the next line with code, whatever the line ends and capitals are', () => {
  const lines = ['REPEAT', ignoring, 'COMMIT;', 'COMMIT;', 'UNTIL FALSE;'];
  for (const end of ['\n', '\r\n', '\r']) {
    expect(commitsShown(silenced('', lines.join('\n')).replaceAll('\n', end))).toBe(1);
  }
  expect(commitsShown(silenced('', lines.join('\n').replace(ignoring, '//CAL-Ignore-Rule Commit-In-Loop : why')))).toBe(
    1,
  );
  expect(commitsShown(silenced('', `REPEAT\n${ignoring}\n${ignoring}\nCOMMIT;\nUNTIL FALSE;`))).toBe(0);
  expect(commitsShown(silenced('', `REPEAT\n${ignoring}s\nCOMMIT;\nUNTIL FALSE;`))).toBe(1);
});

test('F-RUL-11: the next line counts, not the statement, and not the line of the comment', () => {
  const behindCode = (next: string) => silenced('', `REPEAT\nCOMMIT; ${ignoring}\n${next}\nUNTIL FALSE;`);
  expect(commitsShown(behindCode('COMMIT;'))).toBe(1);
  expect(commitsShown(behindCode('CLEARLASTERROR;'))).toBe(1);
  expect(commitsShown(silenced('', `REPEAT\n${ignoring}\nCOMMIT; COMMIT;\nUNTIL FALSE;`))).toBe(0);
  const comment = '// cal-ignore-rule text-not-translatable';
  expect(saidAbout(silenced('', `MESSAGE(\n${comment}\n'Hello you');`), all)).toEqual([]);
  expect(saidAbout(silenced('', `${comment}\nMESSAGE(\n'Hello you');`), all)).toEqual([
    [comment, 'text-not-translatable', 'hint'],
  ]);
});

test('F-RUL-11: a rule that marks only declarations cannot be ignored, because no comment stands above them', () => {
  for (const code of [
    'assigned-not-used',
    'complex-function',
    'name-hides-another',
    'placeholders-differ',
    'temporary-without-temp',
  ]) {
    const doc = new CalDocument(silenced('', `// cal-ignore-rule ${code}\nEXIT;`));
    const meanings = new Meanings(doc, { object: () => undefined, named: () => undefined });
    const said = [...problemsToReport(doc, meanings, { rules: all })].flat();
    expect(said.map((problem) => [problem.code, problem.details])).toEqual([['cannot-be-silenced', [code]]]);
  }
});

test('F-RUL-11: a rule is ignored in the trigger of a field too', () => {
  const text = `OBJECT Table 50000 Boat\n{\n  FIELDS\n  {\n${field(1)}  }\n}\n`;
  expect(commitsShown(text)).toBe(1);
  expect(commitsShown(text.replace(LOOP, `REPEAT\n${ignoring}\nCOMMIT; UNTIL FALSE;`))).toBe(0);
});

test('F-RUL-11, FMT-061: of a comment that ignores, only what it no longer hides is a hint', () => {
  const comment = '// cal-ignore-rule commit-in-loop, nested-with';
  const loop = (last: string) => `REPEAT\n${comment}\nCOMMIT;\n${last}UNTIL FALSE;`;
  expect(saidAbout(silenced('', loop('')), all)).toEqual([[comment, 'nested-with', 'hint']]);
  expect(saidAbout(silenced('', loop('')))).toEqual([]);
  expect(saidAbout(silenced('', `${ignoring}\nEXIT;\n${LOOP}`), all)).toEqual([[ignoring, 'commit-in-loop', 'hint']]);
  expect(saidAbout(silenced('', `EXIT;\n${ignoring}`), all)).toEqual([[ignoring, 'commit-in-loop', 'hint']]);
  const off: RuleSettings = { ownNumbers: [], rules: { 'commit-in-loop': 'off' } };
  expect(saidAbout(silenced('', `${ignoring}\nEXIT;`), off)).toEqual([]);
});

test('Q-PER-4: thousands of comments that ignore a rule take no long step', () => {
  const look = (count: number) => {
    expect(commitsShown(silenced('', `REPEAT\n${`${ignoring}\nCOMMIT;\n`.repeat(count)}UNTIL FALSE;`))).toBe(0);
  };
  expect(growth(look, 1000)).toBeLessThan(MOST_GROWTH);
});
