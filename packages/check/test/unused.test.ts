// What nothing in a project uses, as a build server reports it (specs/006: G1, G6, G7, G8).
import { afterEach, expect, test } from 'vitest';
import { TestProject, codeunit } from './project.ts';

let project: TestProject | undefined;
function projectWith(files: Record<string, string>): TestProject {
  project = new TestProject(files);
  return project;
}
afterEach(() => project?.remove());

const CALL = '      Harbour.Moor;\n';
/** Uses the codeunit, and none of its functions. */
const RUN = '      Harbour.RUN;\n';
/** Calls `Moor` of codeunit 50001, unless it gets other code. */
const caller = (code = CALL) =>
  codeunit(50000, code, 'Start').replace('();', '();\r\n    VAR\r\n      Harbour@1000 : Codeunit 50001;');
const FILES = {
  'a.txt': caller(),
  'b.txt': codeunit(50001, '', 'Moor'),
  'cal-rules.json': '{}',
};
const places = (output: string) => output.match(/^\S+ \w+ \S+(?=:)/gm) ?? [];

test('RES-030, G1: what nothing uses is reported as a hint, where its name stands', async () => {
  const { code, output } = await projectWith(FILES).check();
  expect(code).toBe(0);
  expect(output).toBe(
    [
      "a.txt:1:23: hint unused-object: Nothing in this project uses Codeunit 50000 'Case 50000'.",
      "a.txt:5:15: hint unused-function: Nothing in this project uses function 'Start'.",
      '',
    ].join('\n'),
  );
});

test('G7, F-RUL-4: after the last call is deleted, the function is new, in a file that nobody touched', async () => {
  const opened = projectWith(FILES);
  await opened.check('--accept');
  expect((await opened.check('--fail-on', 'hint')).code).toBe(0);
  opened.write('a.txt', caller(RUN));
  const { code, output } = await opened.check('--fail-on', 'hint');
  expect(code).toBe(1);
  expect(places(output)).toEqual(['b.txt:5:15: hint unused-function']);
});

test('RES-030, G2: a change between unnamed and only named is nothing new', async () => {
  const opened = projectWith({ ...FILES, 'a.txt': codeunit(50000, '', 'Start') });
  await opened.check('--accept');
  opened.write('a.txt', caller(''));
  const { output } = await opened.check('--fail-on', 'hint');
  expect(places(output)).toEqual(['a.txt:7:7: hint unused-variable']);
});

test('F-RUL-2, G8: rules that are off find nothing, and what is not ours is searched but not reported', async () => {
  const opened = projectWith(FILES);
  opened.write('cal-rules.json', '{ "numberRanges": ["50001"] }');
  expect((await opened.check()).output).toBe('');
  opened.write('a.txt', caller(''));
  expect(places((await opened.check()).output)).toEqual([
    'b.txt:1:23: hint unused-object',
    'b.txt:5:15: hint unused-function',
  ]);
  opened.write(
    'cal-rules.json',
    '{ "rules": { "unused-object": "off", "unused-field": "off", "unused-function": "off" } }',
  );
  expect(places((await opened.check()).output)).toEqual(['a.txt:7:7: hint unused-variable']);
});

test('RES-033, G6: while a file cannot be read nothing is unused, and nothing accepted is called repaired', async () => {
  const opened = projectWith({ ...FILES, 'c.txt': codeunit(50002, '') });
  await opened.check('--accept');
  opened.write('c.txt', `<<<<<<< HEAD\r\n${codeunit(50002, '')}`);
  const { code, output, said } = await opened.check();
  expect({ code, output }).toEqual({ code: 2, output: '' });
  expect(said).toContain('Not checked: c.txt: ');
  expect(said).not.toContain('not found any more');
});
