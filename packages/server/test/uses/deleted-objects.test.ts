// Objects that were deleted in the editor are marked wherever they are named (specs/004-checking.md: D12; F-WSP-11).
import { mkdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import type { Diagnostic, PublishDiagnosticsParams } from 'vscode-languageserver/node';
import {
  connectEditor,
  fileNameOf,
  initialize,
  makeTemporaryFolder,
  openDocument,
  waitUntilRead,
  removeFolder,
} from '../editor.ts';
import { TABLE_WITH_GO, callerOfGo } from './uses-fixtures.ts';

const folder = makeTemporaryFolder();
const pathOf = (name: string) => join(folder, name);
const uriOf = (name: string) => pathToFileURL(pathOf(name)).href;
const CALLER = callerOfGo(50001, '      T.Go;\r\n');
const marks = new Map<string, string[]>();
const shown = new Map<string, Diagnostic[]>();
const editor = connectEditor();
editor.onNotification('textDocument/publishDiagnostics', ({ uri, diagnostics }: PublishDiagnosticsParams) => {
  shown.set(fileNameOf(uri), diagnostics);
  const deleted = diagnostics.filter(({ code }) => code === 'deleted-object');
  marks.set(
    fileNameOf(uri),
    deleted.map(({ message, range: { start } }) => `${start.line}: ${message}`),
  );
});
editor.listen();
beforeAll(async () => {
  writeFileSync(pathOf('table.txt'), TABLE_WITH_GO);
  writeFileSync(pathOf('caller.txt'), CALLER);
  await initialize(editor, [folder]);
  await editor.sendNotification('initialized', {});
  await waitUntilRead(editor);
});
afterAll(() => {
  editor.dispose();
  removeFolder(folder);
});

const LINE = CALLER.split('\r\n').findIndex((line) => line.includes('Record 50000'));
const markAt = (line: number) => [`${line}: Table 50000 T was deleted, and is still named here.`];
const MARKED = markAt(LINE);
const within = { timeout: 20_000, interval: 50 };
const pause = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));
/** Longer than changes take to settle, once the files are read; on a busy computer that alone takes seconds. */
async function settled() {
  await pause(100);
  await vi.waitFor(async () => {
    const { index } = await editor.sendRequest<{ index: { waiting: number } }>('cal/state', {});
    expect(index.waiting).toBe(0);
  }, within);
  await pause(1500);
}
const onDisk = (type: 1 | 2 | 3, name = 'table.txt') =>
  editor.sendNotification('workspace/didChangeWatchedFiles', { changes: [{ uri: uriOf(name), type }] });
const files = (name: string) => ({ files: [{ uri: uriOf(name) }] });
const willDelete = (name = 'table.txt') => editor.sendRequest('workspace/willDeleteFiles', files(name));
async function deleteInEditor(name = 'table.txt') {
  await willDelete(name);
  unlinkSync(pathOf(name));
  await editor.sendNotification('workspace/didDeleteFiles', files(name));
  await onDisk(3, name);
}
async function deleteOutside(name = 'table.txt') {
  unlinkSync(pathOf(name));
  await onDisk(3, name);
}
async function write(text = TABLE_WITH_GO, name = 'table.txt') {
  writeFileSync(pathOf(name), text);
  await onDisk(1, name);
}
let version = 1;
const setText = (text: string, name = 'table.txt') =>
  editor.sendNotification('textDocument/didChange', {
    textDocument: { uri: uriOf(name), version: ++version },
    contentChanges: [{ text }],
  });
async function save(text: string, name = 'table.txt') {
  writeFileSync(pathOf(name), text);
  await editor.sendNotification('textDocument/didSave', { textDocument: { uri: uriOf(name) } });
  await onDisk(2, name);
}
const close = (name = 'table.txt') =>
  editor.sendNotification('textDocument/didClose', { textDocument: { uri: uriOf(name) } });
const untilMarked = (expected: string[]) =>
  vi.waitFor(() => expect(marks.get('caller.txt') ?? []).toEqual(expected), within);
const untilKnown = (count: number) =>
  vi.waitFor(async () => {
    const { objects } = await editor.sendRequest<{ objects: object[] }>('cal/objects', { query: 't50000' });
    expect(objects.length).toBe(count);
  }, within);
async function expectNoMarks() {
  await settled();
  expect(marks.get('caller.txt') ?? []).toEqual([]);
}

test('D12: a file that goes without the editor, as in a branch switch, marks nothing', async () => {
  await deleteOutside();
  await expectNoMarks();
  await write();
  await untilKnown(1);
});

test('D12: a file deleted in the editor marks what names its object, until it is back', async () => {
  await deleteInEditor();
  await untilMarked(MARKED);
  await write();
  await untilMarked([]);
});

test('D12: one of two files with the object is deleted, and the other goes later by itself', async () => {
  await write(TABLE_WITH_GO, 'copy.txt');
  await untilKnown(2);
  await deleteInEditor('copy.txt');
  await untilKnown(1);
  await expectNoMarks();
  await deleteOutside();
  await expectNoMarks();
  await write();
  await untilKnown(1);
});

test('D12: a deletion that was announced and did not happen marks nothing later', async () => {
  await willDelete();
  await settled();
  await deleteOutside();
  await expectNoMarks();
  await write();
  await untilKnown(1);
});

test('D12: a deleted file that is still open is marked when its document is closed', async () => {
  await openDocument(editor, uriOf('table.txt'), TABLE_WITH_GO);
  await deleteInEditor();
  await expectNoMarks();
  await close();
  await untilMarked(MARKED);
  await write();
  await untilMarked([]);
});

test('D12: an object cut out of a document is deleted when that is saved, at once too, and undone again', async () => {
  await openDocument(editor, uriOf('table.txt'), TABLE_WITH_GO);
  await setText('');
  await expectNoMarks();
  await setText(TABLE_WITH_GO);
  await setText('');
  await save('');
  await untilMarked(MARKED);
  await setText(TABLE_WITH_GO);
  await untilMarked([]);
  await save(TABLE_WITH_GO);
  await expectNoMarks();
});

test('D12: a document that shows what changed outside marks nothing, nor does a number that is being typed', async () => {
  const other = TABLE_WITH_GO.replace('50000', '50009');
  writeFileSync(pathOf('table.txt'), other);
  await onDisk(2);
  await setText(other);
  await expectNoMarks();
  await setText(TABLE_WITH_GO);
  await settled();
  await setText(TABLE_WITH_GO.replace('50000', '500001'));
  await expectNoMarks();
  await setText(TABLE_WITH_GO);
  await save(TABLE_WITH_GO);
  await close();
  await untilKnown(1);
});

test('D12: marks move with the text, and go from closed files too when they are switched off', async () => {
  await deleteInEditor();
  await untilMarked(MARKED);
  await openDocument(editor, uriOf('caller.txt'), CALLER);
  await editor.sendNotification('textDocument/didChange', {
    textDocument: { uri: uriOf('caller.txt'), version: ++version },
    contentChanges: [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }, text: '\r\n' }],
  });
  await vi.waitFor(() => expect(marks.get('caller.txt')).toEqual(markAt(LINE + 1)), { timeout: 250, interval: 10 });
  await close('caller.txt');
  await untilMarked(MARKED);
  const setOff = (off: string[]) =>
    editor.sendNotification('workspace/didChangeConfiguration', { settings: { cal: { problems: { off } } } });
  await setOff(['deleted-object']);
  await untilMarked([]);
  await setOff([]);
  await untilMarked(MARKED);
});

test('D12: undo hides the marks, and redo or closing without saving brings them back', async () => {
  await write();
  await untilKnown(1);
  await openDocument(editor, uriOf('table.txt'), TABLE_WITH_GO);
  await setText('');
  await save('');
  await untilMarked(MARKED);
  await setText(TABLE_WITH_GO);
  await untilMarked([]);
  await setText('');
  await untilMarked(MARKED);
  await setText(TABLE_WITH_GO);
  await untilMarked([]);
  await close();
  await untilMarked(MARKED);
  await write();
  await untilMarked([]);
  await untilKnown(1);
});

test('D12: a document saved while the change of a branch is still being read marks nothing', async () => {
  const other = TABLE_WITH_GO.replace('50000', '50009');
  await openDocument(editor, uriOf('table.txt'), TABLE_WITH_GO);
  await settled();
  writeFileSync(pathOf('table.txt'), other);
  await onDisk(2);
  await setText(other);
  await editor.sendNotification('textDocument/didSave', { textDocument: { uri: uriOf('table.txt') } });
  await expectNoMarks();
  await close();
  await write();
  await untilKnown(1);
});

test('D12: a number that was saved while the header was being typed marks nothing', async () => {
  await deleteOutside();
  await untilKnown(0);
  await write('', 'new.txt');
  await openDocument(editor, uriOf('new.txt'), '');
  await settled();
  await setText(TABLE_WITH_GO, 'new.txt');
  await save(TABLE_WITH_GO, 'new.txt');
  await settled();
  const longer = TABLE_WITH_GO.replace('50000', '500001');
  await setText(longer, 'new.txt');
  await save(longer, 'new.txt');
  await expectNoMarks();
  await close('new.txt');
  await deleteOutside('new.txt');
  await untilKnown(0);
  await write();
  await untilKnown(1);
});

test('D12: a file is deleted although its document no longer shows the object', async () => {
  await openDocument(editor, uriOf('table.txt'), TABLE_WITH_GO);
  await setText('');
  await deleteInEditor();
  await close();
  await untilMarked(MARKED);
});

test('D12: a document without a file has no marks once it is closed', async () => {
  const uri = 'untitled:Untitled-1';
  await openDocument(editor, uri, CALLER);
  await vi.waitFor(() => expect(marks.get(uri)).toEqual(MARKED), within);
  await editor.sendNotification('textDocument/didClose', { textDocument: { uri } });
  await vi.waitFor(() => expect(marks.get(uri)).toEqual([]), within);
  await settled();
  expect(marks.get(uri)).toEqual([]);
});

test('D12: an object that is pasted elsewhere before the save, and never saved there, is marked', async () => {
  await write();
  await untilKnown(1);
  await untilMarked([]);
  await openDocument(editor, uriOf('table.txt'), TABLE_WITH_GO);
  await openDocument(editor, 'untitled:Untitled-2', '');
  await settled();
  await setText('');
  await editor.sendNotification('textDocument/didChange', {
    textDocument: { uri: 'untitled:Untitled-2', version: ++version },
    contentChanges: [{ text: TABLE_WITH_GO }],
  });
  await save('');
  await expectNoMarks();
  await editor.sendNotification('textDocument/didClose', { textDocument: { uri: 'untitled:Untitled-2' } });
  await untilMarked(MARKED);
  await setText(TABLE_WITH_GO);
  await save(TABLE_WITH_GO);
  await close();
  await untilMarked([]);
  await untilKnown(1);
});

test.each([
  ['OBJECT Table 50000 T', 'OBJECT Table  T'],
  ['OBJECT Table', 'OBJEC Table'],
])('D12, SEM-100: a saved header that is damaged is no deletion: %s, %s', async (header, damaged) => {
  await openDocument(editor, uriOf('table.txt'), TABLE_WITH_GO);
  await settled();
  const text = TABLE_WITH_GO.replace(header, damaged);
  await setText(text);
  await save(text);
  await expectNoMarks();
  await setText(TABLE_WITH_GO);
  await save(TABLE_WITH_GO);
  await close();
  await untilKnown(1);
});

test('D12: a folder is deleted after the deletion of one in it was announced and did not happen', async () => {
  await deleteOutside();
  await untilKnown(0);
  mkdirSync(pathOf('outer/inner'), { recursive: true });
  await write(TABLE_WITH_GO, 'outer/inner/table.txt');
  await untilKnown(1);
  await willDelete('outer/inner');
  await willDelete('outer');
  rmSync(pathOf('outer'), { recursive: true });
  await editor.sendNotification('workspace/didDeleteFiles', files('outer'));
  await onDisk(3, 'outer');
  await untilMarked(MARKED);
});

test('F-WSP-11, Q-PER-1: marks count among the thousand problems that are shown', async () => {
  const name = 'many.txt';
  const [variable] = /^.*Record 50000.*\r\n/m.exec(CALLER) ?? [];
  const variables = Array.from({ length: 1500 }, (_, i) => `      Other${i}@${2000 + i} : Record 50000;\r\n`);
  const text = CALLER.replace('50001', '50005').replace(`${variable}`, `${variable}${variables.join('')}`);
  await write();
  await write(text, name);
  await untilKnown(1);
  await openDocument(editor, uriOf(name), text);
  await willDelete();
  await deleteOutside();
  await editor.sendNotification('workspace/didDeleteFiles', files('table.txt'));
  const shownThere = () => shown.get(name) ?? [];
  await expect.poll(() => shownThere().at(-1)?.message, within).toMatch(/^\d+ more problems are not shown\.$/);
  await expect.poll(() => shownThere().some(({ code }) => code === 'deleted-object'), within).toBe(true);
  expect(shownThere()).toHaveLength(1000);
});
