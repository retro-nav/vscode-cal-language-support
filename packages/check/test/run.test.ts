// cal-check as a build server runs it (specs/005: E2, E3, E3a, E5 to E9, E12).
import { chmodSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import extension from '../../client/package.json' with { type: 'json' };
import { LOOP, NOT_UNUSED, TestProject, codeunit } from './project.ts';

let project: TestProject | undefined;
function projectWith(files: Record<string, string | Uint8Array>): TestProject {
  project = new TestProject(files);
  return project;
}
afterEach(() => project?.remove());

const BASELINE = 'cal-baseline.json';

test('E1, E9: without a rule file only errors count; with one the rules do as well', async () => {
  const opened = projectWith({ 'a.txt': codeunit(50000, LOOP) });
  expect(await opened.check()).toMatchObject({ code: 0, output: '' });
  opened.write('cal-rules.json', `{ "rules": { "commit-in-loop": "warning", ${NOT_UNUSED} } }`);
  const { code, output, said } = await opened.check();
  expect(code).toBe(1);
  expect(output).toBe('a.txt:8:9: warning commit-in-loop: If a later round fails, what was committed here stays.\n');
  expect(said).toContain('1 files. New: 0 errors, 1 warnings, 0 hints.');
});

test('E9: an error fails also without a rule file', async () => {
  const opened = projectWith({ 'a.txt': codeunit(50000, '      Nowhere := 1;\n') });
  expect(await opened.check()).toMatchObject({
    code: 1,
    output: "a.txt:7:7: error unknown-name: There is no 'Nowhere' that can be used here.\n",
  });
});

test('E2: a rule is off, is an error, or counts only for some objects', async () => {
  const opened = projectWith({ 'a.txt': codeunit(50000, LOOP), 'b.txt': codeunit(60000, LOOP) });
  const outputWith = async (rule: string) => {
    opened.write('cal-rules.json', `{ "rules": { "commit-in-loop": ${rule}, ${NOT_UNUSED} } }`);
    return (await opened.check()).output.split('\n').map((line) => line.split(': ').slice(0, 2).join(' '));
  };
  expect(await outputWith('"off"')).toEqual(['']);
  expect(await outputWith('{ "severity": "error", "numberRanges": ["50000..59999"] }')).toEqual([
    'a.txt:8:9 error commit-in-loop',
    '',
  ]);
  expect(await outputWith('{ "objectTypes": ["Table"] }')).toEqual(['']);
});

test('E9: from which seriousness on it fails', async () => {
  const opened = projectWith({ 'a.txt': codeunit(50000, LOOP), 'cal-rules.json': '{}' });
  expect((await opened.check()).code).toBe(0); // a hint
  expect((await opened.check('--fail-on', 'hint')).code).toBe(1);
  opened.write('a.txt', codeunit(50000, '      Nowhere := 1;\n'));
  expect((await opened.check('--fail-on=error')).code).toBe(1);
  expect((await opened.check('--fail-on', 'never')).code).toBe(0);
});

test('E3: a mistake in a file of the project is named with its place, and nothing is called clean', async () => {
  const opened = projectWith({ 'a.txt': codeunit(50000, ''), 'cal-rules.json': '{\n  "rules": { "comit": "off" }\n}' });
  const { code, output, said } = await opened.check();
  expect({ code, output }).toEqual({ code: 2, output: '' });
  expect(said).toContain(`cal-rules.json:2:14: There is no rule 'comit'.`);
  opened.write('cal-rules.json', '{ "rules": { "ms:desing": "off" } }');
  expect(await opened.check()).toMatchObject({ code: 2, said: expect.stringContaining("no family 'ms:desing'") });
  opened.write('cal-rules.json', '{ "numberRanges": ["5000.."] }');
  expect((await opened.check()).code).toBe(2);
  opened.write('cal-rules.json', '{}');
  opened.write(BASELINE, '<<<<<<< HEAD');
  expect((await opened.check()).said).toContain('cal-baseline.json:1:1: ');
});

test('E3: a rule file or baseline whose name has capital letters is a mistake on every system', async () => {
  for (const name of ['Cal-Rules.json', 'cal-Baseline.json']) {
    const opened = projectWith({ 'a.txt': codeunit(50000, ''), [name]: '{}' });
    expect(await opened.check()).toMatchObject({ code: 2, said: expect.stringContaining('in small letters') });
    opened.remove();
  }
});

test('E3a: only the files that `files` names are checked, and a pattern that finds nothing is a mistake', async () => {
  const wrong = codeunit(50000, '      Nowhere := 1;\n');
  const opened = projectWith({
    'Objects/sub/a.cal': wrong,
    'copy/a.cal': wrong,
    'cal-rules.json': `{ "files": ["Objects/**/*.cal"], "rules": { ${NOT_UNUSED} } }`,
  });
  expect((await opened.check()).output.match(/^\S+/gm)).toEqual(['Objects/sub/a.cal:7:7:']);
  opened.write('cal-rules.json', '{ "files": ["Objects", "Objcts/*.cal"] }');
  expect(await opened.check()).toMatchObject({ code: 2, said: 'No C/AL file fits "Objcts/*.cal" in "files".\n' });
});

test('E9: a folder without C/AL, one that does not exist and wrong options are not called clean', async () => {
  const opened = projectWith({ 'readme.txt': 'nothing' });
  for (const args of [
    [],
    ['nowhere'],
    ['--fromat', 'text'],
    ['--format', 'xml'],
    ['--update', '--accept'],
    ['a', 'b'],
  ]) {
    expect((await opened.check(...args)).code, args.join(' ')).toBe(2);
  }
  expect((await opened.check('--help')).code).toBe(0);
  expect((await opened.check('--version')).output.trim()).toBe(extension.version);
});

// An administrator may read everything, and so may anybody on Windows here.
test.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
  'E9: a file that cannot be read makes it fail, and the others are reported all the same',
  async () => {
    const opened = projectWith({ 'a.txt': codeunit(50000, ''), 'b.txt': codeunit(50001, '      Nowhere := 1;\n') });
    chmodSync(join(opened.folder, 'a.txt'), 0o000);
    const { code, output, said } = await opened.check('--accept');
    expect(code).toBe(2);
    expect(output).toContain('b.txt:7:7');
    expect(said).toContain('Not checked: a.txt: ');
    expect(opened.has(BASELINE)).toBe(false);
  },
);

test('E5, E6, E7: accept, one more mistake, a repaired one, update', async () => {
  const opened = projectWith({
    'a.txt': codeunit(50000, LOOP),
    'cal-rules.json': `{ "rules": { "commit-in-loop": "warning", ${NOT_UNUSED} } }`,
  });
  expect((await opened.check()).code).toBe(1);
  expect(opened.has(BASELINE)).toBe(false);
  expect((await opened.check('--accept')).code).toBe(0);
  opened.write('sub/b.txt', codeunit(50000, `\n\n${LOOP.toLowerCase()}`));
  opened.write('a.txt', codeunit(50001, ''));
  expect((await opened.check()).code).toBe(0);

  opened.write('sub/b.txt', codeunit(50000, LOOP + LOOP));
  const more = await opened.check();
  expect(more.code).toBe(1);
  expect(more.output.match(/^\S+/gm)).toEqual(['sub/b.txt:11:9:']);

  opened.write('sub/b.txt', codeunit(50000, ''));
  const repaired = await opened.check();
  expect(repaired.code).toBe(0);
  expect(repaired.said).toContain('1 accepted ones are not found any more');
  const before = opened.read(BASELINE);
  expect(before).toContain('"commit": 1');
  expect((await opened.check('--update')).code).toBe(0);
  expect(opened.read(BASELINE)).toBe('{\n  "version": 1,\n  "accepted": {}\n}\n');
});

test('E7: update never accepts what is new', async () => {
  const opened = projectWith({ 'a.txt': codeunit(50000, '      Nowhere := 1;\n') });
  expect((await opened.check('--update')).code).toBe(1);
  expect(opened.has(BASELINE)).toBe(false);
});

test('E8: with a baseline from original objects only the changes are new', async () => {
  const original = codeunit(80, `      Nowhere := 1;\n${LOOP}`);
  const opened = projectWith({
    'mine/cod80.txt': codeunit(80, `      Nowhere := 1;\n      Elsewhere := 1;\n${LOOP}`),
    'mine/cal-rules.json': '{ "rules": { "commit-in-loop": "error" } }',
    'original/all.txt': original + codeunit(81, LOOP),
  });
  const accepted = await opened.check('mine', '--accept', '--from', 'original');
  expect(accepted).toMatchObject({ code: 0, output: '' });
  expect(opened.has('original/cal-baseline.json')).toBe(false);
  const { code, output } = await opened.check('mine');
  expect(code).toBe(1);
  expect(output).toBe("mine/cod80.txt:8:7: error unknown-name: There is no 'Elsewhere' that can be used here.\n");
});

test('F-WSP-12: of objects outside of the own numbers only errors are reported', async () => {
  const unused = (id: number) =>
    codeunit(id, '      Nowhere := 1;\n').replace('();', '();\r\n    VAR\r\n      Boat@1000 : Integer;');
  const opened = projectWith({
    'a.txt': unused(80),
    'b.txt': unused(50000),
    'cal-rules.json': `{ "numberRanges": ["50000..59999"], "rules": { ${NOT_UNUSED} } }`,
  });
  const { output } = await opened.check();
  expect(output.match(/^\S+ \w+ [\w-]+/gm)).toEqual([
    'a.txt:9:7: error unknown-name',
    'b.txt:7:7: hint unused-variable',
    'b.txt:9:7: error unknown-name',
  ]);
});

test('Q-COR-5, F-RUL-7: a rule that the file does not name, nor its family, is on, and is said to be', async () => {
  const opened = projectWith({
    'a.txt': codeunit(50000, ''),
    'cal-rules.json': '{ "rules": { "commit-in-loop": "off", "ms:readability": "hint" } }',
  });
  const { said } = await opened.check();
  const [, names] = /does not name them: (.*)\.\n/.exec(said) ?? [];
  expect(names.split(', ')).toContain('filter-as-value');
  expect(names.split(', ')).not.toContain('commit-in-loop');
  expect(names.split(', ')).not.toContain('nested-with');
});

test('F-RUL-5: the code page of the file counts, and names outside a–z come out right', async () => {
  const text = codeunit(50000, '      Gr\u00f6\u00dfe := 1;\n');
  const bytes = Uint8Array.from(
    text,
    (character) => ({ '\u00f6': 0x94, '\u00df': 0xe1 })[character] ?? character.charCodeAt(0),
  );
  const opened = projectWith({ 'a.txt': bytes, 'cal-rules.json': '{ "encoding": "cp850" }' });
  expect((await opened.check()).output).toContain("'Gr\u00f6\u00dfe'");
});

test('E10: several reports at once, into files and the output', async () => {
  const opened = projectWith({ 'a.txt': codeunit(50000, '      Nowhere := 1;\n') });
  const { output } = await opened.check(
    '--format',
    'text',
    '--format=gitlab=out/quality.json',
    '--format=sarif=x.sarif',
  );
  expect(output).toMatch(/^a\.txt:7:7: /);
  expect(JSON.parse(opened.read('out/quality.json'))).toHaveLength(1);
  expect(JSON.parse(opened.read('x.sarif')).runs[0].results).toHaveLength(1);
});

test('F-RUL-5: a file that was meant to be C/AL and does not begin like it was not checked', async () => {
  const wrong = codeunit(50001, '      Nowhere := 1;\n');
  const opened = projectWith({ 'a.txt': codeunit(50000, ''), 'b.txt': wrong, 'readme.txt': 'Read me first' });
  await opened.check('--accept');
  const accepted = opened.read(BASELINE);
  const bracketed = wrong.replace('OBJECT Codeunit 50001 Case 50001', 'OBJECT [Codeunit 50001 Case]');
  const nameless = wrong.replace(' Case 50001', '');
  const headed = (header: string) => wrong.replace('OBJECT Codeunit', header);
  const cases = [headed('Object Codeunit'), headed('OBJECT CODEUNIT'), headed('\ufeffOBJECT Codeunit')];
  for (const text of [wrong, bracketed, nameless, ...cases, `// exported by hand\r\n${wrong}`]) {
    opened.write('b.txt', `<<<<<<< HEAD\r\n${text}`);
    const { code, said } = await opened.check('--update');
    expect(code).toBe(2);
    expect(said).toContain('Not checked: b.txt: something stands before its first object');
    expect(said).toContain('The baseline was not changed');
    expect(said).toContain('which are not followed: readme.txt.');
    expect(opened.read(BASELINE)).toBe(accepted);
  }
});

// Only Linux has names that are no UTF-8, as after unpacking an archive from Windows. Nobody can open them by the name that is listed.
test.skipIf(process.platform !== 'linux')('F-RUL-5: what is listed and cannot be found was not checked', async () => {
  const opened = projectWith({ 'a.txt': codeunit(50000, '') });
  const latin = (name: string) => Buffer.from(`${opened.folder}/${name}`, 'latin1');
  writeFileSync(latin('K\xe4se.cal'), codeunit(50001, '      Nowhere := 1;\n'));
  mkdirSync(latin('Verk\xe4ufe'));
  const { code, said } = await opened.check('--accept');
  expect(code).toBe(2);
  expect(said).toContain('Not checked: K\ufffdse.cal: ');
  expect(said).toContain('Not checked: Verk\ufffdufe: ');
  expect(opened.has(BASELINE)).toBe(false);
});

// Windows lets only some users make links.
test.skipIf(process.platform === 'win32')('F-RUL-5: links are not followed, and that is said', async () => {
  const opened = projectWith({ 'mine/a.txt': codeunit(50000, ''), 'b.txt': codeunit(50001, '') });
  symlinkSync(join(opened.folder, 'b.txt'), join(opened.folder, 'mine/link.txt'));
  expect((await opened.check('mine')).said).toContain('which are not followed: mine/link.txt.');
});

test('F-RUL-4: an empty name of a folder accepts nothing', async () => {
  const opened = projectWith({ 'a.txt': codeunit(50000, '      Nowhere := 1;\n') });
  expect((await opened.check('--accept', '--from=')).code).toBe(2);
  expect((await opened.check('', '--accept')).code).toBe(2);
  expect(opened.has(BASELINE)).toBe(false);
});

test('E8: originals in two versions accept as much as one of them has', async () => {
  const original = codeunit(80, '      Nowhere := 1;\n');
  const opened = projectWith({
    'mine/cod80.txt': codeunit(80, '      Nowhere := 1;\n      Nowhere := 1;\n'),
    'original/w1/c.txt': original,
    'original/dk/c.txt': original,
  });
  expect((await opened.check('mine', '--accept', '--from', 'original')).code).toBe(0);
  const { code, output } = await opened.check('mine');
  expect(code).toBe(1);
  expect(output.match(/^\S+/gm)).toEqual(['mine/cod80.txt:8:7:']);
});

test('F-RUL-6: every file has a path of its own, also when the check starts in a folder of the project', async () => {
  const wrong = codeunit(50000, '      Nowhere := 1;\n');
  const opened = projectWith({ 'p/a.txt': wrong, 'p/Objects/a.txt': wrong.replaceAll('50000', '50001') });
  const { output } = await opened.checkIn('p/Objects', '..');
  expect(output.match(/^[^:]+/gm)).toEqual(['Objects/a.txt', 'a.txt']);
});

test('F-RUL-6: a report of the run before does not stay when the project cannot be checked', async () => {
  const opened = projectWith({ 'a.txt': codeunit(50000, '') });
  await opened.check('--format', 'junit=r.xml');
  expect(opened.has('r.xml')).toBe(true);
  opened.write('cal-rules.json', '{');
  expect((await opened.check('--format', 'junit=r.xml')).code).toBe(2);
  expect(opened.read('r.xml')).toContain('some files could not be checked');
});

test('F-RUL-6: the first report is written as well when the project cannot be checked', async () => {
  const opened = projectWith({ 'a.txt': codeunit(50000, ''), 'cal-rules.json': '{' });
  expect((await opened.check('--format', 'junit=out/r.xml')).code).toBe(2);
  expect(opened.read('out/r.xml')).toContain('some files could not be checked');
});

test('FMT-002: a note that speaks of objects is no C/AL', async () => {
  const opened = projectWith({ 'a.txt': codeunit(50000, ''), 'b.txt': 'Order:\nObject table 18 is exported first.\n' });
  expect((await opened.check()).code).toBe(0);
});

test.skipIf(process.platform === 'win32')('F-RUL-6: a report may go to a link, which stays', async () => {
  const opened = projectWith({ 'a.cal': codeunit(50000, ''), 'real.xml': 'old' });
  symlinkSync(join(opened.folder, 'real.xml'), join(opened.folder, 'link.xml'));
  await opened.check('--format', 'junit=link.xml');
  expect(readFileSync(join(opened.folder, 'real.xml'), 'utf8')).toContain('nothing new was found');
});

test('F-RUL-6: a report that was written keeps its findings when another cannot be written', async () => {
  const opened = projectWith({ 'a.txt': codeunit(50000, '      Nowhere := 1;\n'), folder: 'a file' });
  const { code } = await opened.check('--format', 'gitlab=q.json', '--format', 'junit=folder/r.xml');
  expect(code).toBe(2);
  expect(JSON.parse(opened.read('q.json'))).toHaveLength(1);
});

const TRANSLATED = codeunit(50000, '      MESSAGE(Sunk);\n').replace(
  'CODE\r\n  {\r\n',
  "CODE\r\n  {\r\n    VAR\r\n      Sunk@1000 : TextConst 'ENU=The boat has sunk.';\r\n\r\n",
);

test('G12, F-TRN-1: a text lacks only the languages that the project names, and the baseline knows each by itself', async () => {
  const opened = projectWith({ 'a.txt': TRANSLATED, 'cal-rules.json': `{ "rules": { ${NOT_UNUSED} } }` });
  expect(await opened.check()).toMatchObject({ code: 0, output: '' });
  opened.write('cal-rules.json', `{ "languages": ["ENU", "DEU"], "rules": { ${NOT_UNUSED} } }`);
  expect(await opened.check()).toMatchObject({
    code: 1,
    output: 'a.txt:6:30: warning missing-translation: The DEU text is missing, so users read another language.\n',
  });
  await opened.check('--accept');
  expect((await opened.check()).code).toBe(0);
  opened.write('cal-rules.json', `{ "languages": ["ENU", "DEU", "FRA"], "rules": { ${NOT_UNUSED} } }`);
  expect((await opened.check()).output).toMatch(/^a\.txt:6:30: .* The FRA text is missing[^\n]*\n$/);
});

test('G12, F-RUL-4: adding one language leaves the accepted gaps of the others accepted', async () => {
  const languages = '{ "languages": ["ENU", "DEU", "FRA"] }';
  const opened = projectWith({ 'a.txt': TRANSLATED.replace('ENU=', 'DEU='), 'cal-rules.json': languages });
  await opened.check('--accept');
  opened.write('a.txt', TRANSLATED.replace('ENU=', 'DEU=Boot;ENU='));
  expect(await opened.check()).toMatchObject({ code: 0, output: '' });
});

test('G14: a language that nobody can read makes it fail', async () => {
  const opened = projectWith({ 'a.txt': TRANSLATED, 'cal-rules.json': '{ "languages": ["German"] }' });
  expect(await opened.check()).toMatchObject({ code: 2, said: expect.stringContaining('three capital letters') });
});
