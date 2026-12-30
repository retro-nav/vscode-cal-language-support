// What nothing in a project uses: after the check of the project, and as a list (specs/006: F-USE-1, G4, G6, G7, G8).
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { CodeAction, ProtocolConnection, PublishDiagnosticsParams } from 'vscode-languageserver/node';
import { run } from '../../check/src/run.ts';
import type { ChangeAnswer, CheckAnswer, CheckSummary, UnusedAnswer, UnusedNews } from '../src/protocol.ts';
import {
  CHECKER,
  SEEKER,
  WORKER,
  connectEditor,
  initialize,
  makeTemporaryFolder,
  openDocument,
  removeFolder,
  waitUntilRead,
  withCrLf,
} from './editor.ts';

const codeunit = (id: number, functionName: string, code = '', attribute = '') =>
  withCrLf(`OBJECT Codeunit ${id} Case ${id}
{
  CODE
  {
${attribute}    PROCEDURE ${functionName}@1();
    VAR
      Harbour@1000 : Codeunit 50001;
    BEGIN
${code}    END;

    BEGIN
    END.
  }
}
`);
const CALL = '      Harbour.Moor;\n';
const FILES = {
  'cal-rules.json': '{ "rules": { "unused-object": "off" } }',
  'a.cal': codeunit(50000, 'Start', CALL, '    [External]\n'),
  'b.cal': codeunit(50001, 'Moor'),
};

let folder = '';
let editor: ProtocolConnection;
let news: UnusedNews[] = [];
const published = new Map<string, PublishDiagnosticsParams>();
const uri = (name: string) => pathToFileURL(join(folder, name)).href;
const shown = (name: string) => published.get(uri(name))?.diagnostics ?? [];
const unused = (name: string) =>
  shown(name)
    .filter(({ code }) => String(code).startsWith('unused-f'))
    .map(({ code, range }) => `${range.start.line + 1}:${range.start.character + 1} ${code}`);

beforeEach(() => {
  folder = makeTemporaryFolder();
  published.clear();
  news = [];
});
afterEach(() => {
  editor.dispose();
  removeFolder(folder);
});

async function start(files: Record<string, string>, capabilities: object = {}) {
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(folder, name), text);
  }
  editor = connectEditor(SEEKER, 0);
  editor.onNotification('textDocument/publishDiagnostics', (params: PublishDiagnosticsParams) => {
    published.set(params.uri, params);
  });
  editor.onNotification('cal/project/unusedSearched', (told: UnusedNews) => {
    news.push(told);
  });
  editor.listen();
  await initialize(editor, [folder], capabilities);
  await editor.sendNotification('initialized', {});
  await waitUntilRead(editor);
}
async function save(name: string, text: string) {
  writeFileSync(join(folder, name), text);
  await editor.sendNotification('workspace/didChangeWatchedFiles', { changes: [{ uri: uri(name), type: 2 }] });
  await waitUntilRead(editor);
}
async function check(): Promise<CheckSummary> {
  const answer = await editor.sendRequest<CheckAnswer>('cal/project/check');
  if (answer.outcome !== 'checked') {
    throw new Error(JSON.stringify(answer));
  }
  return answer.summary;
}
const list = () => editor.sendRequest<UnusedAnswer>('cal/unused/find');
const change = (what: 'accept' | 'update', check: number) =>
  editor.sendRequest<ChangeAnswer>('cal/baseline/change', { change: what, check });
const onBuildServer = () =>
  run(['.', '--fail-on', 'hint'], {
    programs: { worker: WORKER, checker: CHECKER },
    currentFolder: folder,
    output: () => {},
    say: () => {},
  });
const WITHOUT_CALL = { ...FILES, 'a.cal': codeunit(50000, 'Start', '', '    [External]\n') };
/** So many that something can happen while they are searched. */
const MANY = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`x${i}.cal`, codeunit(60000 + i, `Go${i}`)]));
const OFF = '{ "rules": { "unused-object": "off", "unused-field": "off", "unused-function": "off" } }';
/** Without the call the variable of both is unused, which every file says about itself. */
const VARIABLES = 2;

test('RES-030, G7: what nothing uses comes after the check, faded, and only that', async () => {
  await start(WITHOUT_CALL);
  expect(await check()).toMatchObject({ isNew: { hint: VARIABLES }, isSearchingUnused: true });
  await expect.poll(() => unused('b.cal')).toEqual(['5:15 unused-function']);
  const [finding] = shown('b.cal').filter(({ code }) => code === 'unused-function');
  expect(finding).toMatchObject({ severity: 3, tags: [1], message: "Nothing in this project uses function 'Moor'." });
  expect(unused('a.cal')).toEqual([]); // extensions may call it (DCL-027)
  await save('cal-rules.json', '{ "rules": { "unused-function": "warning" } }');
  await expect.poll(() => unused('b.cal')).toEqual([]);
  await check();
  await expect
    .poll(() => shown('b.cal').find(({ code }) => code === 'unused-function'))
    .toMatchObject({
      severity: 2,
      tags: [1],
    });
});

test('G8: without a rule that asks for it nothing is searched', async () => {
  await start({
    ...WITHOUT_CALL,
    'cal-rules.json': '{ "rules": { "unused-object": "off", "unused-field": "off", "unused-function": "off" } }',
  });
  expect(await check()).toMatchObject({ isSearchingUnused: false });
});

test('F-RUL-4, Q-COR-5: accepting before the search is over accepts what the build server finds, and says how much', async () => {
  await start(WITHOUT_CALL);
  const { check: number } = await check();
  expect(await change('accept', number)).toMatchObject({ outcome: 'changed', after: 1 + VARIABLES, unseen: 1 });
  expect(await onBuildServer()).toBe(0);
  const later = await check();
  expect(later).toMatchObject({ unneeded: 0, isNew: { hint: 0 } });
  await expect.poll(async () => (await list()).outcome).toBe('found'); // the search in the background is over then
  expect(unused('b.cal')).toEqual([]);
  expect(await change('update', later.check)).toMatchObject({
    outcome: 'changed',
    before: 1 + VARIABLES,
    after: 1 + VARIABLES,
  });
});

test('F-RUL-4: after the search is over nothing is accepted that nobody has seen', async () => {
  await start(WITHOUT_CALL);
  const { check: number } = await check();
  await expect.poll(() => unused('b.cal')).toEqual(['5:15 unused-function']);
  expect(await change('accept', number)).toMatchObject({ outcome: 'changed', after: 1 + VARIABLES, unseen: 0 });
  await expect.poll(() => unused('b.cal')).toEqual([]);
});

test('RES-030: in an open document it stays, moves with the text, and goes when the file is saved', async () => {
  await start(WITHOUT_CALL);
  const text = WITHOUT_CALL['b.cal'];
  await openDocument(editor, uri('b.cal'), text);
  await check();
  await expect.poll(() => unused('b.cal')).toEqual(['5:15 unused-function']);
  const at = { line: 1, character: 0 };
  await editor.sendNotification('textDocument/didChange', {
    textDocument: { uri: uri('b.cal'), version: 2 },
    contentChanges: [{ range: { start: at, end: at }, text: '\r\n' }],
  });
  await expect.poll(() => unused('b.cal')).toEqual(['6:15 unused-function']);
  await save('b.cal', text.replace('{', '\r\n{'));
  await expect.poll(() => unused('b.cal')).toEqual([]);
});

test('F-RUL-8: who has checked is told when unused code is new, or accepted for nothing', async () => {
  await start(WITHOUT_CALL);
  const { check: number } = await check();
  await expect.poll(() => news).toEqual([{ outcome: 'found', check: number, isNew: 1, unneeded: 0 }]);
  await change('accept', number);
  await save('a.cal', FILES['a.cal']);
  news = [];
  const { check: next } = await check();
  await expect.poll(() => news).toEqual([{ outcome: 'found', check: next, isNew: 0, unneeded: 1 }]);
});

test('RES-030: the search goes on when the user stops accepting', async () => {
  await start({ ...WITHOUT_CALL, ...MANY }, { window: { workDoneProgress: true } });
  let isAccepting = false;
  editor.onRequest('window/workDoneProgress/create', () => null);
  editor.onNotification('$/progress', ({ token, value }: { token: string; value: { kind: string } }) => {
    if (isAccepting && value.kind === 'begin') {
      void editor.sendNotification('window/workDoneProgress/cancel', { token });
    }
  });
  const { check: number } = await check();
  isAccepting = true;
  expect(await change('accept', number)).toEqual({ outcome: 'stopped' });
  await expect.poll(() => unused('b.cal')).toEqual(['5:15 unused-function']);
});

test('RES-030: the search goes on when the user stops another check', async () => {
  await start({ ...WITHOUT_CALL, ...MANY }, { window: { workDoneProgress: true } });
  let isStopping = false;
  editor.onRequest('window/workDoneProgress/create', () => null);
  editor.onNotification('$/progress', ({ token, value }: { token: string; value: { kind: string } }) => {
    if (isStopping && value.kind === 'begin') {
      void editor.sendNotification('window/workDoneProgress/cancel', { token });
    }
  });
  await check();
  isStopping = true;
  expect(await editor.sendRequest<CheckAnswer>('cal/project/check')).toEqual({ outcome: 'stopped' });
  await expect.poll(() => unused('b.cal')).toEqual(['5:15 unused-function']);
});

test('SEM-100: in an open document the unused function is marked, and not a used one whose name begins alike', async () => {
  const longer = '    PROCEDURE MoorAll@2();\r\n    BEGIN\r\n    END;\r\n\r\n';
  const text = FILES['b.cal'].replace('    PROCEDURE Moor@1', `${longer}    PROCEDURE Moor@1`);
  await start({ ...FILES, 'a.cal': FILES['a.cal'].replace('Harbour.Moor;', 'Harbour.MoorAll;'), 'b.cal': text });
  await check();
  await expect.poll(() => unused('b.cal')).toEqual(['9:15 unused-function']);
  await openDocument(editor, uri('b.cal'), text);
  await list();
  expect(unused('b.cal')).toEqual(['9:15 unused-function']);
});

test('Q-COR-5: accepted unused code is unneeded when its rules are off, as on the build server', async () => {
  await start(WITHOUT_CALL);
  await change('accept', (await check()).check);
  await save('cal-rules.json', OFF);
  expect(await check()).toMatchObject({ unneeded: 1, isSearchingUnused: false });
});

test('RES-033, SEM-100: what is used again is not faded in an open document, although it was accepted', async () => {
  await start(WITHOUT_CALL);
  await change('accept', (await check()).check);
  await openDocument(editor, uri('b.cal'), WITHOUT_CALL['b.cal']);
  await save('a.cal', FILES['a.cal']);
  await check();
  await expect.poll(() => news.length).toBe(1);
  await save('cal-baseline.json', '{ "version": 1, "accepted": {} }');
  await list(); // a round trip, after everything was published
  expect(unused('b.cal')).toEqual([]);
});

test('RES-033: a file that arrives while the search runs counts', async () => {
  await start({ ...WITHOUT_CALL, ...MANY });
  const running = list();
  await new Promise((next) => setTimeout(next, 150));
  writeFileSync(join(folder, 'c.cal'), codeunit(50002, 'Go', CALL));
  const answer = await running;
  expect(answer.outcome === 'found' && answer.things.map(({ name }) => name)).not.toContain('Moor');
});

test('RES-030: a change of the settings leaves it where the text has moved it', async () => {
  await start(WITHOUT_CALL);
  await openDocument(editor, uri('b.cal'), WITHOUT_CALL['b.cal']);
  await check();
  await expect.poll(() => unused('b.cal')).toEqual(['5:15 unused-function']);
  const at = { line: 1, character: 0 };
  await editor.sendNotification('textDocument/didChange', {
    textDocument: { uri: uri('b.cal'), version: 2 },
    contentChanges: [{ range: { start: at, end: at }, text: '\r\n' }],
  });
  await editor.sendNotification('workspace/didChangeConfiguration', { settings: { cal: {} } });
  await list();
  expect(unused('b.cal')).toEqual(['6:15 unused-function']);
});

test('RES-030: it is there when its file is opened, and once', async () => {
  await start(WITHOUT_CALL);
  await check();
  await expect.poll(() => unused('b.cal')).toEqual(['5:15 unused-function']);
  published.clear();
  await openDocument(editor, uri('b.cal'), WITHOUT_CALL['b.cal']);
  await expect.poll(() => unused('b.cal')).toEqual(['5:15 unused-function']);
});

test('F-USE-1, G4: the list has everything, with the reason to keep it, also without a rule file', async () => {
  await start(WITHOUT_CALL);
  rmSync(join(folder, 'cal-rules.json'));
  await editor.sendNotification('workspace/didChangeConfiguration', {
    settings: { cal: { numberRanges: ['50001'] } },
  });
  const answer = await list();
  if (answer.outcome !== 'found') {
    throw new Error(JSON.stringify(answer));
  }
  const lines = answer.things.map(({ kind, name, state, kept = '', file, line, isOurs }) =>
    [answer.files[file].slice(-5), line + 1, kind, name, state, kept, isOurs].join(' '),
  );
  expect(lines.sort()).toEqual([
    'a.cal 1 object Case 50000 unnamed external false',
    'a.cal 6 function Start unnamed external false',
    'b.cal 1 object Case 50001 named only  true',
    'b.cal 5 function Moor unnamed  true',
  ]);
});

test('G6, RES-033: when a file cannot be read, the list names it and calls nothing unused', async () => {
  await start(WITHOUT_CALL);
  rmSync(join(folder, 'a.cal'));
  mkdirSync(join(folder, 'a.cal'));
  writeFileSync(join(folder, 'c.txt'), `Exported by hand\r\n${codeunit(50002, 'Go')}`);
  expect(await list()).toMatchObject({ outcome: 'notAble', reason: expect.stringContaining('c.txt') });
});

test('F-USE-1: who asks while the search runs already, gets its answer', async () => {
  await start(WITHOUT_CALL);
  await check();
  const [one, two] = await Promise.all([list(), list()]);
  expect(one).toEqual(two);
  expect(one.outcome).toBe('found');
  await expect.poll(() => unused('b.cal')).toEqual(['5:15 unused-function']);
});

test('RES-032, F-USE-3: nothing offers to delete what is unused', async () => {
  await start(WITHOUT_CALL);
  await openDocument(editor, uri('b.cal'), WITHOUT_CALL['b.cal']);
  await check();
  await expect.poll(() => unused('b.cal')).toEqual(['5:15 unused-function']);
  const [finding] = shown('b.cal').filter(({ code }) => code === 'unused-function');
  const actions = await editor.sendRequest<CodeAction[] | null>('textDocument/codeAction', {
    textDocument: { uri: uri('b.cal') },
    range: finding?.range,
    context: { diagnostics: [finding] },
  });
  expect(actions).toEqual([
    expect.objectContaining({ command: expect.objectContaining({ command: 'cal.projectSettings' }) }),
  ]);
});

test('RES-030: the search goes on when accepting is refused', async () => {
  await start({ ...WITHOUT_CALL, ...MANY });
  const { check: number } = await check();
  await save('x7.cal', codeunit(60007, 'Renamed'));
  expect(await change('accept', number)).toMatchObject({ outcome: 'notAble' });
  await expect.poll(() => unused('b.cal')).toEqual(['5:15 unused-function']);
});

test('RES-030: who has checked is told when the search cannot be finished', async () => {
  mkdirSync(join(folder, 'sub'));
  await start({
    ...WITHOUT_CALL,
    ...MANY,
    'cal-rules.json': '{ "files": ["*.cal", "sub/*.cal"] }',
    'sub/s.cal': codeunit(50009, 'Last'),
  });
  await check();
  rmSync(join(folder, 'sub', 's.cal'));
  await expect.poll(() => news).toEqual([{ outcome: 'notAble', reason: expect.stringContaining('sub/*.cal') }]);
});

test('RES-030: what is found in a file that arrived during the search goes when that file changes', async () => {
  await start({ ...WITHOUT_CALL, ...MANY });
  await check();
  writeFileSync(join(folder, 'd.cal'), codeunit(50003, 'Late'));
  await expect.poll(() => unused('d.cal')).toEqual(['5:15 unused-function']);
  await save('d.cal', `\r\n${codeunit(50003, 'Later')}`);
  await expect.poll(() => unused('d.cal')).toEqual([]);
});
