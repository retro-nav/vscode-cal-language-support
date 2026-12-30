// The check of the whole project in the editor (specs/005: F-RUL-8, F-RUL-4).
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
});
afterEach(() => {
  editor.dispose();
  removeFolder(folder);
});

function write(name: string, text: string) {
  mkdirSync(dirname(path(name)), { recursive: true });
  writeFileSync(path(name), text);
}
async function start(files: Record<string, string>) {
  for (const [name, text] of Object.entries(files)) {
    write(name, text);
  }
  editor = connectEditor();
  editor.onNotification('textDocument/publishDiagnostics', (params: PublishDiagnosticsParams) => {
    published.set(params.uri, params);
  });
  editor.listen();
  await initialize(editor, [folder]);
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
const change = (what: 'accept' | 'update') => editor.sendRequest<ChangeAnswer>('cal/baseline/change', { change: what });
async function summary() {
  const answer = await check();
  if (answer.outcome !== 'checked') {
    throw new Error(JSON.stringify(answer));
  }
  return answer.summary;
}
const onBuildServer = () =>
  run([], {
    programs: { worker: WORKER, checker: CHECKER },
    currentFolder: folder,
    output: () => {},
    say: () => {},
  });

const TWO = {
  'cal-rules.json': '{ "rules": { "commit-in-loop": "warning" } }',
  'a.cal': codeunit(50000, COMMIT),
  'b.cal': codeunit(50001, '      Nowhere := 1;\n'),
};

test('F-RUL-8: what is new in files that nobody has opened stands among the problems', async () => {
  await start(TWO);
  expect(codes('a.cal')).toEqual([]);
  expect(await summary()).toEqual({
    files: 2,
    isNew: { error: 1, warning: 1, hint: 0 },
    hidden: 0,
    accepted: 0,
    unneeded: 0,
    failed: 0,
    isOutdated: false,
    hasRules: true,
  });
  await expect.poll(() => codes('a.cal')).toEqual(['commit-in-loop']);
  await expect.poll(() => codes('b.cal')).toEqual(['unknown-name']);
});

test('F-RUL-8, F-RUL-4, Q-COR-5: after accepting nothing is new, here and on the build server', async () => {
  await start(TWO);
  await summary();
  expect(await onBuildServer()).toBe(1);
  expect(await change('accept')).toEqual({ outcome: 'changed', before: 0, after: 2 });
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
  expect(await change('update')).toEqual({ outcome: 'changed', before: 2, after: 1 });
  expect(await summary()).toMatchObject({ isNew: { error: 1 }, accepted: 1, unneeded: 0 });
});

test('F-RUL-8: the baseline is not changed by a check that is older than the files, nor without one', async () => {
  await start(TWO);
  expect(await change('accept')).toMatchObject({ outcome: 'notAble' });
  await summary();
  await save('b.cal', codeunit(50001, ''));
  expect(await change('accept')).toMatchObject({ outcome: 'notAble' });
  expect(existsSync(path('cal-baseline.json'))).toBe(false);
});

test('F-RUL-8, E3: where cal-check ends with 2, the reason is said and nothing is checked', async () => {
  await start(TWO);
  await save('cal-rules.json', '{ "rules": { "comit-in-loop": "off" } }');
  expect(await check()).toMatchObject({ outcome: 'notAble', reason: expect.stringContaining('cal-rules.json') });
  await save('cal-rules.json', '{ "files": ["Nothing"] }');
  expect(await check()).toMatchObject({ outcome: 'notAble', reason: expect.stringContaining('finds no C/AL file') });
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

test('F-RUL-8: unsaved text counts, and an open document shows its own problems at once', async () => {
  await start(TWO);
  await openDocument(editor, uri('b.cal'), codeunit(50001, ''));
  expect(await summary()).toMatchObject({ isNew: { error: 0, warning: 1 } });
  await expect.poll(() => codes('a.cal')).toEqual(['commit-in-loop']);
  await openDocument(editor, uri('a.cal'), codeunit(50000, COMMIT));
  // The first list that comes for it holds the finding: nothing may vanish when somebody clicks on it.
  const first = await new Promise<PublishDiagnosticsParams>((resolve) => {
    editor.onNotification('textDocument/publishDiagnostics', (params: PublishDiagnosticsParams) => {
      published.set(params.uri, params);
      if (params.uri === uri('a.cal')) {
        resolve(params);
      }
    });
  });
  expect(first.diagnostics.map(({ code }) => code)).toEqual(['commit-in-loop']);
  await editor.sendNotification('textDocument/didClose', { textDocument: { uri: uri('a.cal') } });
  await waitUntilRead(editor);
  expect(codes('a.cal')).toEqual(['commit-in-loop']);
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
