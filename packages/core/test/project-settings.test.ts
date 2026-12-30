// The settings of a project as a list, and changes that leave the rest of the file alone (F-RUL-10).
import { expect, test } from 'vitest';
import {
  applyEdits,
  changeSetting,
  familyNames,
  familyOf,
  newRuleFile,
  projectSettings,
  readRuleFile,
  ruleCodes,
} from '../src/index.ts';

function settingsOf(text: string) {
  const listed = projectSettings(text);
  if (!('settings' in listed)) {
    throw new Error(listed.mistakes[0].message);
  }
  return listed.settings.flatMap((one) => [one, ...(one.more ?? [])]);
}
const shown = (text: string, path: string) => settingsOf(text).find((one) => one.path.join('/') === path)?.shown;

function changed(text: string, path: string, value: string): string {
  const change = changeSetting(text, path.split('/'), value);
  if (!('edits' in change)) {
    throw new Error(change.mistake);
  }
  return applyEdits(text, change.edits);
}

test('F-RUL-10: the list has everything that the file can say', () => {
  const titles = settingsOf('{}').map(({ path }) => path.join('/'));
  for (const name of ['files', 'numberRanges', 'encoding', 'languages', 'completeWorkspace', 'tests/versionTags']) {
    expect(titles).toContain(name);
  }
  expect(titles).toEqual(expect.arrayContaining([...familyNames, ...ruleCodes].map((name) => `rules/${name}`)));
  expect(titles).toContain('rules/complex-function/limit');
  expect(titles).not.toContain('rules/commit-in-loop/limit');
});

test.each<[string, string, [string, string], string]>([
  ['an empty file', '{}', ['encoding', 'cp852'], '{\n  "encoding": "cp852"\n}'],
  ['a value', '{ "encoding": "auto" /* ours */ }', ['encoding', 'cp852'], '{ "encoding": "cp852" /* ours */ }'],
  [
    'a list',
    '{ "encoding": "auto" }',
    ['numberRanges', '50000..50099,37'],
    '{ "numberRanges": ["50000..50099", "37"], "encoding": "auto" }',
  ],
  ['a list with quotes', '{}', ['languages', '"ENU", DEU'], '{\n  "languages": ["ENU", "DEU"]\n}'],
  ['true', '{}', ['completeWorkspace', 'yes'], '{\n  "completeWorkspace": true\n}'],
  ['something inside', '{}', ['tests/versionTags', 'QA'], '{\n  "tests": { "versionTags": ["QA"] }\n}'],
  [
    'its neighbour stays',
    '{ "tests": { "numberRanges": ["1"] } }',
    ['tests/versionTags', 'QA'],
    '{ "tests": { "versionTags": ["QA"], "numberRanges": ["1"] } }',
  ],
  [
    'a line of its own',
    '{\r\n  // where\r\n  "encoding": "auto"\r\n}',
    ['files', 'Objects'],
    '{\r\n  "files": ["Objects"],\r\n  // where\r\n  "encoding": "auto"\r\n}',
  ],
  [
    'the last one goes',
    '{\n  "encoding": "auto", // code\n  "languages": ["ENU"]\n}',
    ['languages', ''],
    '{\n  "encoding": "auto" // code\n}',
  ],
  [
    'the first one goes',
    '{\n  "languages": ["ENU"],\n  // code\n  "encoding": "auto"\n}',
    ['languages', ''],
    '{\n  // code\n  "encoding": "auto"\n}',
  ],
  [
    'what is said behind the bracket stays there',
    '{ // ACME\n  "encoding": "auto"\n}',
    ['languages', 'ENU'],
    '{ // ACME\n  "languages": ["ENU"],\n  "encoding": "auto"\n}',
  ],
  [
    'an item with a comma stays whole',
    '{ "files": ["Sales, old", "New"] }',
    ['files', '"Sales, old", New, More'],
    '{ "files": ["Sales, old", "New", "More"] }',
  ],
  ['the only one goes', '{ "languages": ["ENU"] }', ['languages', ''], '{  }'],
  ['a rule', '{}', ['rules/commit-in-loop', 'off'], '{\n  "rules": { "commit-in-loop": "off" }\n}'],
  [
    'a limit keeps what was said',
    '{ "rules": { "complex-function": "warning" } }',
    ['rules/complex-function/limit', '25'],
    '{ "rules": { "complex-function": { "severity": "warning", "limit": 25 } } }',
  ],
  [
    'how serious keeps the limit',
    '{ "rules": { "complex-function": { "limit": 25 } } }',
    ['rules/complex-function', 'error'],
    '{ "rules": { "complex-function": { "severity": "error", "limit": 25 } } }',
  ],
  [
    'off',
    '{ "rules": { "complex-function": { "limit": 25 } } }',
    ['rules/complex-function', 'off'],
    '{ "rules": { "complex-function": "off" } }',
  ],
  [
    'only in some objects',
    '{}',
    ['rules/commit-in-loop/objectTypes', 'Codeunit, Report'],
    '{\n  "rules": { "commit-in-loop": { "objectTypes": ["Codeunit", "Report"] } }\n}',
  ],
])('F-RUL-10: changed is only what was asked for: %s', (_, before, [path, value], after) => {
  expect(changed(before, path, value)).toBe(after);
});

test('F-RUL-10: a family is switched, also when its rules have lines of their own', () => {
  const text = changed(newRuleFile({}), 'rules/ms:design', 'off');
  for (const code of ruleCodes) {
    expect(shown(text, `rules/${code}`) === 'off', code).toBe(familyOf(code) === 'ms:design');
  }
  expect(text).not.toMatch(/^ *"ms:design"/m); // it would say nothing, because every rule has its line
  expect(changed('{}', 'rules/ms:design', 'off')).toBe('{\n  "rules": { "ms:design": "off" }\n}');
  const some = changed('{ "rules": { "text-too-long": { "objectTypes": ["Page"] } } }', 'rules/ms:design', 'error');
  expect(shown(some, 'rules/ms:design')).toBe('error');
  expect(shown(some, 'rules/text-too-long')).toBe('error, Page');
});

test('F-RUL-10: every change of a new file can be read again, and keeps its comments', () => {
  const text = newRuleFile({});
  const comments = (written: string) => written.match(/\/\/.*/g);
  const given = { list: '37', folders: 'Objects', number: '20', 'some of': 'Page' };
  for (const { path, input } of settingsOf(text)) {
    const value = input.is === 'one of' ? input.choices[1].value : given[input.is];
    const after = changed(text, path.join('/'), path[0] === 'languages' ? 'DEU' : value);
    expect(readRuleFile(after)).toHaveProperty('file');
    expect(comments(after), path.join('/')).toEqual(comments(text));
  }
});

test.each([
  ['numberRanges', '5000..', /Write one number/],
  ['languages', 'german', /three capital letters/],
  ['files', 'C:\\NAV', /Write \/ between folders/],
  ['rules/complex-function/limit', 'many', /whole number/],
  ['rules/complex-function/limit', '0', /whole number/],
  ['rules/nothing', 'off', /no setting/],
])('F-RUL-10: what the file could not hold is refused with the words of its reader: %s %s', (path, value, words) => {
  expect(changeSetting('{}', path.split('/'), value)).toEqual({ mistake: expect.stringMatching(words) });
});

test('F-RUL-10: clearing what is not set changes nothing', () => {
  const text = '{ "rules": { "commit-in-loop": "hint" } }';
  expect(changeSetting(text, ['files'], '')).toEqual({ edits: [] });
  expect(changeSetting(text, ['rules', 'commit-in-loop', 'objectTypes'], '')).toEqual({ edits: [] });
  // The empty list counts before the settings of the editor, so it may not go by itself.
  expect(changeSetting('{ "numberRanges": [] }', ['numberRanges'], '')).toEqual({ edits: [] });
});

test.each([
  ['in a list', '{ "numberRanges": [\n "1", // Sales\n "2"\n] }', 'numberRanges', '1, 2, 3'],
  ['in a rule', '{ "rules": { "complex-function": {\n // agreed\n "limit": 25 } } }', 'rules/complex-function', 'off'],
  ['before the comma', '{ "languages": ["ENU"] // ours\n, "encoding": "auto" }', 'languages', ''],
])('F-RUL-10: a change that would delete a comment is refused: %s', (_, text, path, value) => {
  expect(changeSetting(text, path.split('/'), value)).toEqual({ mistake: expect.stringMatching(/comment/) });
});

test('F-RUL-10: slashes in a text are no comment', () => {
  expect(changed('{ "files": ["A/**/*.cal"] }', 'files', 'B')).toBe('{ "files": ["B"] }');
});

test('F-RUL-10: blanks before a comment do not stop the server', () => {
  const text = `{ "encoding": "auto", "languages": ["ENU"]${' '.repeat(5000)}${'/'.repeat(5000)}\n}`;
  expect(readRuleFile(changed(text, 'languages', ''))).toHaveProperty('file');
});

test('F-RUL-10: what only the settings of the editor say is shown as theirs, unless the file says something', () => {
  const editor = { numberRanges: ['50000..99999'], encoding: 'cp852', completeWorkspace: true };
  const listed = (text: string, name: string) => {
    const result = projectSettings(text, editor);
    return 'settings' in result ? result.settings.find(({ path }) => path[0] === name) : undefined;
  };
  expect(listed('{}', 'numberRanges')?.shown).toBe('50000..99999, from your VS Code settings only');
  expect(listed('{}', 'completeWorkspace')).toMatchObject({ shown: expect.stringMatching(/^yes, from/), written: '' });
  expect(listed('{}', 'numberRanges')?.isInFile).toBe(false);
  expect(listed('{ "numberRanges": [] }', 'numberRanges')).toMatchObject({
    shown: 'everything is yours',
    isInFile: true,
  });
  expect(listed('{ "encoding": "auto" }', 'encoding')?.shown).toBe('auto');
});

test('F-RUL-10: types of objects are found however they are written', () => {
  const text = '{ "rules": { "commit-in-loop": { "objectTypes": ["codeunit"] } } }';
  const types = settingsOf(text).find(({ path }) => path.join('/') === 'rules/commit-in-loop/objectTypes');
  expect(types?.written).toBe('Codeunit');
});

test('F-RUL-10: a limit that the family sets cannot be cleared at the rule', () => {
  const text = '{ "rules": { "ms:design": { "objectTypes": ["Page"] } } }';
  expect(changeSetting(text, ['rules', 'text-too-long', 'objectTypes'], '')).toEqual({
    mistake: expect.stringMatching(/family/),
  });
});

test('F-RUL-10: a file with a mistake is not changed', () => {
  expect(projectSettings('{ "encoding": 1 }')).toHaveProperty('mistakes');
  expect(changeSetting('{ "encoding": 1 }', ['encoding'], 'auto')).toHaveProperty('mistake');
});
