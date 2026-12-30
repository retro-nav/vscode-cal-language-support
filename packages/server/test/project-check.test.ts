// The check of the whole project in the editor (specs/005: F-RUL-8, F-RUL-4).
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { ProtocolConnection, PublishDiagnosticsParams } from 'vscode-languageserver/node';
import { run } from '../../check/src/run.ts';
import type { ChangeAnswer, CheckAnswer } from '../src/session/project-check.ts';
import {
  CHECKER,
  WORKER,
  connectEditor,
  initialize,
  makeTemporaryFolder,
  openDocument,
  removeFolder,
  waitUntilRead,
  withCrLf,
} from './editor.ts';

const COMMIT = '      REPEAT\n        COMMIT;\n      UNTIL FALSE;\n';
const codeunit = (id: number, code: string) =>
  withCrLf(`OBJECT Codeunit ${id} Case ${id}
{
  CODE
  {
    PROCEDURE Go@1();
    BEGIN
${code}    END;

    BEGIN
    END.
  }
}
`);

let folder = '';
let editor: ProtocolConnection;
const published = new Map<string, PublishDiagnosticsParams>();
const path = (name: string) => join(folder, name);
const uri = (name: string) => pathToFileURL(path(name)).href;
const codes = (name: string) => published.get(uri(name))?.diagnostics.map(({ code }) => code) ?? [];

beforeEach(() => {
  folder = makeTemporaryFolder();
  published.clear();
  last = 0;
});
afterEach(() => {
  editor.dispose();
  removeFolder(folder);
});

function write(name: string, text: string) {
  mkdirSync(dirname(path(name)), { recursive: true });
  writeFileSync(path(name), text);
}
const pause = (milliseconds: number) => new Promise((next) => setTimeout(next, milliseconds));
async function start(files: Record<string, string>, folders = [folder]) {
  for (const [name, text] of Object.entries(files)) {
    write(name, text);
  }
  editor = connectEditor();
  editor.onNotification('textDocument/publishDiagnostics', (params: PublishDiagnosticsParams) => {
    published.set(params.uri, params);
  });
  editor.listen();
  await initialize(editor, folders);
  await editor.sendNotification('initialized', {});
  await waitUntilRead(editor);
}
const changed = (name: string, type = 2) =>
  editor.sendNotification('workspace/didChangeWatchedFiles', { changes: [{ uri: uri(name), type }] });
async function save(name: string, text: string) {
  write(name, text);
  await changed(name);
  await waitUntilRead(editor);
}
const check = () => editor.sendRequest<CheckAnswer>('cal/project/check');
let last = 0;
const change = (what: 'accept' | 'update', seen = last) =>
  editor.sendRequest<ChangeAnswer>('cal/baseline/change', { change: what, check: seen });
async function summary() {
  const answer = await check();
  if (answer.outcome !== 'checked') {
    throw new Error(JSON.stringify(answer));
  }
  last = answer.summary.check;
  return answer.summary;
}
const onBuildServer = (project = '.') =>
  run([project], {
    programs: { worker: WORKER, checker: CHECKER },
    currentFolder: folder,
    output: () => {},
    say: () => {},
  });

const TWO = {
  // Nothing calls anything here; what that means is tested in `unused.test.ts`.
  'cal-rules.json':
    '{ "rules": { "commit-in-loop": "warning", "unused-object": "off", "unused-field": "off", "unused-function": "off" } }',
  'a.cal': codeunit(50000, COMMIT),
  'b.cal': codeunit(50001, '      Nowhere := 1;\n'),
};

test('F-RUL-8: what is new in files that nobody has opened stands among the problems', async () => {
  await start(TWO);
  expect(codes('a.cal')).toEqual([]);
  expect(await summary()).toEqual({
    check: expect.any(Number),
    files: 2,
    isNew: { error: 1, warning: 1, hint: 0 },
    hidden: 0,
    accepted: 0,
    unneeded: 0,
    failed: 0,
    isOutdated: false,
    hasRules: true,
    isSearchingUnused: false,
  });
  await expect.poll(() => codes('a.cal')).toEqual(['commit-in-loop']);
  await expect.poll(() => codes('b.cal')).toEqual(['unknown-name']);
});

test('F-RUL-8, F-RUL-4, Q-COR-5: after accepting nothing is new, here and on the build server', async () => {
  await start(TWO);
  await summary();
  expect(await onBuildServer()).toBe(1);
  expect(await change('accept')).toEqual({ outcome: 'changed', before: 0, after: 2, unseen: 0 });
  await expect.poll(() => [...codes('a.cal'), ...codes('b.cal')]).toEqual([]);
  expect(await onBuildServer()).toBe(0);
  expect(await summary()).toMatchObject({ isNew: { error: 0, warning: 0 }, accepted: 2, unneeded: 0 });
});

test('F-RUL-8, E7: updating removes what is repaired, and accepts nothing', async () => {
  await start(TWO);
  await summary();
  await change('accept');
  await save('a.cal', codeunit(50000, ''));
  await save('b.cal', codeunit(50001, '      Nowhere := 1;\n      Elsewhere := 1;\n'));
  expect(await summary()).toMatchObject({ isNew: { error: 1 }, accepted: 1, unneeded: 1 });
  expect(await change('update')).toEqual({ outcome: 'changed', before: 2, after: 1, unseen: 0 });
  expect(await summary()).toMatchObject({ isNew: { error: 1 }, accepted: 1, unneeded: 0 });
});

test('F-RUL-8: the baseline is changed only by the last check, and only while it is still true', async () => {
  await start(TWO);
  expect(await change('accept')).toMatchObject({ outcome: 'notAble' });
  const { check: first } = await summary();
  await summary();
  expect(await change('accept', first)).toMatchObject({ outcome: 'notAble' });
  write('b.cal', codeunit(50001, '')); // and nobody announces it
  expect(await change('accept')).toMatchObject({ outcome: 'notAble' });
  expect(existsSync(path('cal-baseline.json'))).toBe(false);
});

test('F-RUL-8, E3: where cal-check ends with 2, the reason is said and nothing is checked', async () => {
  await start(TWO);
  await save('cal-rules.json', '{ "rules": { "comit-in-loop": "off" } }');
  expect(await check()).toMatchObject({ outcome: 'notAble', reason: expect.stringContaining('cal-rules.json') });
  await save('cal-rules.json', '{ "files": ["Nothing"] }');
  expect(await check()).toMatchObject({
    outcome: 'notAble',
    reason: expect.stringContaining('No C/AL file fits "Nothing"'),
  });
  await save('cal-rules.json', '{}');
  await save('cal-baseline.json', '{ "version": 9 }');
  expect(await check()).toMatchObject({ outcome: 'notAble', reason: expect.stringContaining('cal-baseline.json') });
  await save('cal-baseline.json', '{ "version": 1, "accepted": {} }');
  expect(await check()).toMatchObject({ outcome: 'checked' });
  for (const name of ['a.cal', 'b.cal']) {
    rmSync(path(name));
    await changed(name, 3);
  }
  await waitUntilRead(editor);
  expect(await check()).toMatchObject({ outcome: 'notAble' });
});

test('F-RUL-8, Q-COR-5: only what is saved counts, as on the build server', async () => {
  await start(TWO);
  await openDocument(editor, uri('b.cal'), codeunit(50001, ''));
  expect(await summary()).toMatchObject({ isNew: { error: 1, warning: 1 } });
  await change('accept');
  expect(await onBuildServer()).toBe(0);
});

test('F-RUL-8: a problem does not vanish when its file is opened, and is back when it is closed without saving', async () => {
  await start(TWO);
  await summary();
  await expect.poll(() => codes('a.cal')).toEqual(['commit-in-loop']);
  const seen: unknown[][] = [];
  editor.onNotification('textDocument/publishDiagnostics', (params: PublishDiagnosticsParams) => {
    published.set(params.uri, params);
    if (params.uri === uri('a.cal')) {
      seen.push(params.diagnostics.map(({ code }) => code));
    }
  });
  await openDocument(editor, uri('a.cal'), codeunit(50000, COMMIT));
  await expect.poll(() => seen.length).toBeGreaterThan(0);
  expect(seen[0]).toEqual(['commit-in-loop']);
  const contentChanges = [{ text: codeunit(50000, '') }];
  await editor.sendNotification('textDocument/didChange', {
    textDocument: { uri: uri('a.cal'), version: 2 },
    contentChanges,
  });
  await expect.poll(() => codes('a.cal')).toEqual([]);
  await editor.sendNotification('textDocument/didClose', { textDocument: { uri: uri('a.cal') } });
  await expect.poll(() => codes('a.cal')).toEqual(['commit-in-loop']);
});

test('F-RUL-8, Q-COR-5: of several folders the one with the rules is checked, as the build server does', async () => {
  const caller = codeunit(50000, '      Other.Missing;\n').replace(
    '();',
    '();\r\n    VAR\r\n      Other@1000 : Codeunit 50001;',
  );
  for (const [name, text] of Object.entries({
    'one/cal-rules.json': '{}',
    'one/a.cal': caller,
    'one/b.cal': codeunit(50001, ''),
    'two/b.cal': codeunit(50001, ''),
    'two/c.cal': codeunit(50002, '      Nowhere := 1;\n'),
  })) {
    write(name, text);
  }
  await start({}, [path('one'), path('two')]);
  expect(await summary()).toMatchObject({ files: 2, isNew: { error: 1 }, folder: path('one') });
  await change('accept');
  expect(await onBuildServer('one')).toBe(0);
});

test('F-RUL-8: what changes during a check is never shown as it was before', async () => {
  await start(TWO);
  const running = summary();
  write('b.cal', codeunit(50001, ''));
  await changed('b.cal');
  const { isOutdated, isNew } = await running;
  expect(isOutdated || isNew.error === 0).toBe(true); // it may have read the new text already
  await waitUntilRead(editor);
  expect(codes('b.cal')).toEqual([]);
});

test('F-RUL-8, SEM-100: a file that changes loses what was found in it, and other rules make everything uncertain', async () => {
  await start(TWO);
  await summary();
  await expect.poll(() => codes('b.cal')).toEqual(['unknown-name']);
  await save('b.cal', codeunit(50001, '      Nowhere := 2;\n'));
  await expect.poll(() => codes('b.cal')).toEqual([]);
  expect(codes('a.cal')).toEqual(['commit-in-loop']);
  await save('cal-rules.json', '{ "rules": { "commit-in-loop": "off" } }');
  await expect.poll(() => codes('a.cal')).toEqual([]);
});

test('F-RUL-8: a second check ends the first', async () => {
  await start(TWO);
  const [first, second] = await Promise.all([check(), check()]);
  expect(first).toEqual({ outcome: 'stopped' });
  expect(second).toMatchObject({ outcome: 'checked', summary: { isNew: { error: 1, warning: 1 } } });
});

test('F-RUL-8, Q-COR-5: what the editor hides is counted, because the build server reports it', async () => {
  await start(TWO);
  const settings = { cal: { problems: { off: ['unknown-name'] } } };
  await editor.sendNotification('workspace/didChangeConfiguration', { settings });
  expect(await summary()).toMatchObject({ isNew: { error: 1, warning: 1 }, hidden: 1 });
  await expect.poll(() => codes('a.cal')).toEqual(['commit-in-loop']);
  expect(codes('b.cal')).toEqual([]);
  await change('accept');
  expect(readFileSync(path('cal-baseline.json'), 'utf8')).toContain('unknown-name');
});

test('F-RUL-4: what somebody else writes into the baseline while it is being changed is not lost', async () => {
  await start(TWO);
  await summary();
  const theirs = '{ "version": 1, "accepted": { "Table 18": { "mine": { "unknown-name": { "colleague": 7 } } } } }';
  const answer = change('accept');
  await pause(100);
  write('cal-baseline.json', theirs);
  expect(await answer).toMatchObject({ outcome: 'notAble' });
  expect(readFileSync(path('cal-baseline.json'), 'utf8')).toBe(theirs);
});

test('F-RUL-8: news that comes late about a file that was checked as it is hides nothing', async () => {
  await start(TWO);
  await summary();
  await expect.poll(() => codes('b.cal')).toEqual(['unknown-name']);
  await changed('b.cal');
  await changed('.');
  await waitUntilRead(editor);
  expect(codes('b.cal')).toEqual(['unknown-name']);
  expect(await change('accept')).toMatchObject({ outcome: 'changed', after: 2 });
});

test('F-RUL-8: a baseline that changes during a check counts, and the check says that it is old', async () => {
  await start(TWO);
  await summary();
  await change('accept');
  const accepted = readFileSync(path('cal-baseline.json'), 'utf8');
  await save('cal-baseline.json', '{ "version": 1, "accepted": {} }');
  const running = summary();
  await pause(100);
  await save('cal-baseline.json', accepted);
  expect(await running).toMatchObject({ isNew: { error: 0, warning: 0 }, isOutdated: true });
  expect([...codes('a.cal'), ...codes('b.cal')]).toEqual([]);
});

test('F-RUL-8: a file that changed still counts for which of two equal findings is new', async () => {
  const twice = codeunit(50001, '      Nowhere := 1;\n');
  const accepted = { 'Codeunit 50001': { go: { 'unknown-name': { nowhere: 1 } } } };
  await start({ 'x.cal': twice, 'y.cal': twice, 'cal-baseline.json': JSON.stringify({ version: 1, accepted }) });
  expect(await summary()).toMatchObject({ isNew: { error: 1 } });
  await expect.poll(() => codes('y.cal')).toEqual(['unknown-name']);
  await save('x.cal', `${twice}\r\n`);
  await save('cal-baseline.json', JSON.stringify({ version: 1, accepted }, null, 1));
  await waitUntilRead(editor);
  expect(codes('y.cal')).toEqual(['unknown-name']);
});

test('F-RUL-8: a file or folder that arrives during a check makes it old, or is checked', async () => {
  for (const [name, arrives] of [
    ['c.cal', 'c.cal'],
    ['new/d.cal', 'new'],
  ]) {
    await start(TWO);
    const running = summary();
    await pause(100);
    write(name, codeunit(50002, '      Nowhere := 1;\n'));
    await changed(arrives, 1);
    const { isOutdated, isNew } = await running;
    expect(isOutdated || isNew.error === 2, name).toBe(true);
    rmSync(path(name));
    await changed(arrives, 3);
    await summary();
    const accepting = change('accept');
    await pause(100);
    write(name, codeunit(50002, '      Nowhere := 1;\n'));
    await changed(arrives, 1);
    expect(await accepting, name).toMatchObject({ outcome: 'notAble' });
    editor.dispose();
    rmSync(path(name));
  }
});

test('F-RUL-8: a file of another folder of the workspace does not make the check old', async () => {
  for (const [name, text] of Object.entries(TWO)) {
    write(`one/${name}`, text);
  }
  write('two/x.cal', codeunit(50005, ''));
  await start({}, [path('one'), path('two')]);
  const running = summary();
  write('two/new.cal', codeunit(50006, ''));
  await changed('two/new.cal', 1);
  expect(await running).toMatchObject({ files: 2, isOutdated: false });
});

// Windows lets only some users make links.
test.skipIf(process.platform === 'win32')(
  'F-RUL-8, F-WSP-5: a file that nobody can look at does not keep the news about others away',
  async () => {
    await start(TWO);
    await summary();
    await expect.poll(() => codes('b.cal')).toEqual(['unknown-name']);
    rmSync(path('a.cal'));
    symlinkSync(path('a.cal'), path('a.cal')); // a link to itself: asking for its size fails
    write('b.cal', codeunit(50001, ''));
    const changes = ['a.cal', 'b.cal'].map((name) => ({ uri: uri(name), type: 2 }));
    await editor.sendNotification('workspace/didChangeWatchedFiles', { changes });
    await expect.poll(() => codes('b.cal')).toEqual([]);
  },
);
