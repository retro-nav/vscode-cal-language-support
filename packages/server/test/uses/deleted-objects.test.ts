// Objects that were deleted in the editor are marked wherever they are named (specs/004-checking.md: D12; F-WSP-11).
import { rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import type { PublishDiagnosticsParams } from 'vscode-languageserver/node';
import { connectEditor, fileNameOf, initialize, makeTemporaryFolder, openDocument, waitUntilRead } from '../editor.ts';
import { TABLE_WITH_GO, callerOfGo } from './uses-fixtures.ts';

const folder = makeTemporaryFolder();
const pathOf = (name: string) => join(folder, name);
const uriOf = (name: string) => pathToFileURL(pathOf(name)).href;
const CALLER = callerOfGo(50001, '      T.Go;\r\n');
const marks = new Map<string, string[]>();
const editor = connectEditor();
editor.onNotification('textDocument/publishDiagnostics', ({ uri, diagnostics }: PublishDiagnosticsParams) => {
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
  rmSync(folder, { recursive: true, force: true });
});

const LINE = CALLER.split('\r\n').findIndex((line) => line.includes('Record 50000'));
const MARKED = [`${LINE}: Table 50000 T was deleted, and is still named here.`];
const within = { timeout: 20_000, interval: 50 };
/** Longer than changes take to settle. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 1500));
const changed = (type: 1 | 3) =>
  editor.sendNotification('workspace/didChangeWatchedFiles', { changes: [{ uri: uriOf('table.txt'), type }] });
let version = 1;
const setText = (text: string) =>
  editor.sendNotification('textDocument/didChange', {
    textDocument: { uri: uriOf('table.txt'), version: ++version },
    contentChanges: [{ text }],
  });

test('D12: a file that goes without the editor, as in a branch switch, marks nothing', async () => {
  unlinkSync(pathOf('table.txt'));
  await changed(3);
  await settled();
  expect(marks.get('caller.txt') ?? []).toEqual([]);
  writeFileSync(pathOf('table.txt'), TABLE_WITH_GO);
  await changed(1);
  await vi.waitFor(async () => {
    const { objects } = await editor.sendRequest<{ objects: object[] }>('cal/objects', { query: 't50000' });
    expect(objects.length).toBe(1);
  }, within);
});

test('D12: a file deleted in the editor marks what names its object, until it is back', async () => {
  await editor.sendRequest('workspace/willDeleteFiles', { files: [{ uri: uriOf('table.txt') }] });
  unlinkSync(pathOf('table.txt'));
  await changed(3);
  await vi.waitFor(() => expect(marks.get('caller.txt')).toEqual(MARKED), within);
  writeFileSync(pathOf('table.txt'), TABLE_WITH_GO);
  await changed(1);
  await vi.waitFor(() => expect(marks.get('caller.txt')).toEqual([]), within);
});

test('D12: an object that is cut out of an open text is marked, and undone again; not when the disk says the same', async () => {
  await openDocument(editor, uriOf('table.txt'), TABLE_WITH_GO);
  await settled();
  await setText('');
  await vi.waitFor(() => expect(marks.get('caller.txt')).toEqual(MARKED), within);
  await setText(TABLE_WITH_GO);
  await vi.waitFor(() => expect(marks.get('caller.txt')).toEqual([]), within);
  await settled();
  const other = TABLE_WITH_GO.replace('50000', '50009');
  writeFileSync(pathOf('table.txt'), other);
  await setText(other);
  await settled();
  expect(marks.get('caller.txt')).toEqual([]);
});
