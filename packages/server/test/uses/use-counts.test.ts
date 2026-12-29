// Lens counts where the text and the files differ, and the reasons beside a zero (specs/004-checking.md: D11; F-LNS-1, RES-031, RES-032).
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import type { CodeLens } from 'vscode-languageserver/node';
import { connectEditor, initialize, makeTemporaryFolder, openDocument, waitUntilRead, withCrLf } from '../editor.ts';
import { TABLE_WITH_GO, callerOfGo, codeSection } from './uses-fixtures.ts';

const DOUBLED = withCrLf(`OBJECT Codeunit 50002 Doubled
{
${codeSection(`    PROCEDURE Start@1();
    BEGIN
      Inner;
      Inner;
    END;

    LOCAL PROCEDURE Inner@2();
    BEGIN
    END;

`)}`);
const UPGRADE = withCrLf(`OBJECT Codeunit 50003 Upgrade
{
  PROPERTIES
  {
    Subtype=Upgrade;
  }
${codeSection(`    PROCEDURE Convert@1();
    BEGIN
    END;

`)}`);
const REASONS = withCrLf(`OBJECT Codeunit 50004 Reasons
{
${codeSection(`    [ServiceEnabled]
    PROCEDURE Serve@1();
    BEGIN
    END;

    PROCEDURE OnBeforeTestRun@2();
    BEGIN
    END;

    PROCEDURE ShowHelp@3(Note@1000 : Notification);
    BEGIN
    END;

    PROCEDURE Shared@4();
    BEGIN
    END;

    LOCAL PROCEDURE Own@5();
    BEGIN
    END;

    [Integration]
    LOCAL PROCEDURE OnNothing@6();
    BEGIN
    END;

`)}`);
const FILES: Record<string, string> = {
  'table.txt': TABLE_WITH_GO,
  'caller.txt': callerOfGo(50001, '      T.Go;\r\n'),
  'doubled.txt': DOUBLED,
  'doubled-copy.txt': DOUBLED,
  'upgrade.txt': UPGRADE,
  'reasons.txt': REASONS,
};
const folder = makeTemporaryFolder();
const uriOf = (name: string) => (name.startsWith('untitled:') ? name : pathToFileURL(join(folder, name)).href);
const editor = connectEditor();
let refreshes = 0;
editor.onRequest('workspace/codeLens/refresh', () => {
  refreshes++;
  return null;
});
editor.listen();
beforeAll(async () => {
  for (const [name, text] of Object.entries(FILES)) {
    writeFileSync(join(folder, name), text);
  }
  await initialize(editor, [folder], { workspace: { codeLens: { refreshSupport: true } } });
  await editor.sendNotification('initialized', {});
  await waitUntilRead(editor);
});
afterAll(() => {
  editor.dispose();
  rmSync(folder, { recursive: true, force: true });
});
const close = (name: string) =>
  editor.sendNotification('textDocument/didClose', { textDocument: { uri: uriOf(name) } });

/** The title above each name of an object. */
async function titlesIn(name: string, text = FILES[name]): Promise<Record<string, string | undefined>> {
  const lines = text.split('\r\n');
  const lenses = await editor.sendRequest<CodeLens[]>('textDocument/codeLens', { textDocument: { uri: uriOf(name) } });
  const resolved = await Promise.all(
    lenses.filter(({ data }) => data).map((lens) => editor.sendRequest<CodeLens>('codeLens/resolve', lens)),
  );
  return Object.fromEntries(
    resolved.map(({ range: { start, end }, command }) => [
      lines[start.line].slice(start.character, end.character),
      command?.title,
    ]),
  );
}

test('D11, OBJ-080: a local function is counted in its own file only', async () => {
  await openDocument(editor, uriOf('doubled.txt'), DOUBLED);
  expect(await titlesIn('doubled.txt')).toMatchObject({ Inner: '2 uses' });
});

test('D11: uses in a document without a file are counted for itself, and for no other', async () => {
  const text = DOUBLED.replace('50002', '50009');
  await openDocument(editor, uriOf('untitled:One'), text);
  await openDocument(editor, uriOf('untitled:Two'), callerOfGo(50008, '      T.Go;\r\n'));
  expect(await titlesIn('untitled:One', text)).toMatchObject({ Inner: '2 uses' });
  await openDocument(editor, uriOf('table.txt'), TABLE_WITH_GO);
  expect(await titlesIn('table.txt')).toMatchObject({ Go: '1 use' });
  await close('untitled:One');
  await close('untitled:Two');
});

test('D11: uses that were never saved go when the document is closed, and the editor asks again', async () => {
  const more = callerOfGo(50001, '      T.Go;\r\n      T.Go;\r\n');
  await openDocument(editor, uriOf('caller.txt'), FILES['caller.txt']);
  await editor.sendNotification('textDocument/didChange', {
    textDocument: { uri: uriOf('caller.txt'), version: 2 },
    contentChanges: [{ text: more }],
  });
  await close('doubled.txt');
  // Something has to be counted anew, or the number before the change stays (behaviour 8).
  writeFileSync(join(folder, 'extra.txt'), callerOfGo(50010, ''));
  await editor.sendNotification('workspace/didChangeWatchedFiles', { changes: [{ uri: uriOf('extra.txt'), type: 1 }] });
  await vi.waitFor(async () => expect(await titlesIn('table.txt')).toMatchObject({ Go: '2 uses' }), 20_000);
  refreshes = 0;
  await close('caller.txt');
  expect(await titlesIn('table.txt')).toMatchObject({ Go: '1 use' });
  await vi.waitFor(() => expect(refreshes).toBeGreaterThan(0), 5000);
});

test('D11: a document outside of the workspace counts while it is open, and one that opened with unsaved text until then', async () => {
  const other = makeTemporaryFolder();
  const uri = pathToFileURL(join(other, 'loose.txt')).href;
  const goes = async () => (await titlesIn('table.txt')).Go;
  expect(await goes()).toBe('1 use');
  const closeUri = () => editor.sendNotification('textDocument/didClose', { textDocument: { uri } });
  await openDocument(editor, uri, callerOfGo(50011, '      T.Go;\r\n'));
  expect(await goes()).toBe('2 uses');
  await closeUri();
  expect(await goes()).toBe('1 use');
  // As long as the file, and with another use.
  await openDocument(editor, uriOf('caller.txt'), FILES['caller.txt'].replace('T.Go;', 'T.Xx;'));
  await openDocument(editor, uri, callerOfGo(50011, '')); // so that all are counted anew
  expect(await goes()).toMatch(/^not named/);
  await close('caller.txt');
  expect(await goes()).toBe('1 use');
  await closeUri();
  rmSync(other, { recursive: true, force: true });
});

test('D11: a file that is no C/AL takes no number away', async () => {
  await openDocument(editor, uriOf('upgrade.txt'), UPGRADE);
  const titles = titlesIn('upgrade.txt'); // counted for the first time
  writeFileSync(join(folder, 'log.txt'), 'one');
  await editor.sendNotification('workspace/didChangeWatchedFiles', { changes: [{ uri: uriOf('log.txt'), type: 1 }] });
  expect((await titles).Convert).toMatch(/^not named in this workspace/);
});

test('RES-031, RES-032, DCL-032: why something may run although nothing names it', async () => {
  await openDocument(editor, uriOf('reasons.txt'), REASONS);
  const platform = 'not named in this workspace (the platform may run it)';
  const outside = 'not named in this workspace (web services and extensions are not seen)';
  expect(await titlesIn('upgrade.txt')).toMatchObject({ Convert: platform });
  expect(await titlesIn('reasons.txt')).toMatchObject({
    Serve: platform,
    OnBeforeTestRun: platform,
    ShowHelp: 'not named in this workspace (a notification may run it)',
    Shared: outside,
    Own: 'not named in this workspace',
    OnNothing: 'not named in this workspace (extensions are not seen)',
  });
});

test('D11, Q-PER-1: a file with thousands of fields has lenses above its objects and functions only', async () => {
  const field = (id: number) => `    { ${id}   ;   ;F${id}                 ;Code10         }\n`;
  const text = withCrLf(`OBJECT Table 50020 Wide
{
  FIELDS
  {
${Array.from({ length: 5001 }, (_, index) => field(index + 1)).join('')}  }
${codeSection('    PROCEDURE Go@1();\n    BEGIN\n    END;\n\n')}`);
  await openDocument(editor, uriOf('untitled:Wide'), text);
  expect(Object.keys(await titlesIn('untitled:Wide', text))).toEqual(['Wide', 'Go']);
  await close('untitled:Wide');
});
