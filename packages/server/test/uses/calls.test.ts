// Call hierarchy (specs/004-checking.md: D10; F-NAV-8, DCL-041, DCL-046).
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type {
  CallHierarchyIncomingCall,
  CallHierarchyItem,
  CallHierarchyOutgoingCall,
  Range,
} from 'vscode-languageserver/node';
import {
  connectEditor,
  initialize,
  makeTemporaryFolder,
  openDocument,
  positionOf,
  waitUntilRead,
  withCrLf,
} from '../editor.ts';
import { codeSection } from './uses-fixtures.ts';

const FILES: Record<string, string> = {
  'pier.txt': `OBJECT Codeunit 50000 Pier
{
  PROPERTIES
  {
    OnRun=BEGIN
            Land;
          END;

  }
${codeSection(`    PROCEDURE Land@1();
    BEGIN
      Check;
      Check;
      OnLanded;
      MESSAGE('Check');
    END;

    LOCAL PROCEDURE Check@2();
    BEGIN
    END;

    PROCEDURE Dock@4();
    BEGIN
    END;

    [Integration]
    LOCAL PROCEDURE OnLanded@3();
    BEGIN
    END;

`)}`,
  'crew.txt': `OBJECT Codeunit 50001 Crew
{
${codeSection(`    VAR
      Pier@1000 : Codeunit 50000;

    PROCEDURE Work@1();
    BEGIN
      Pier.Land;
    END;

    [EventSubscriber(Codeunit,50000,OnLanded)]
    LOCAL PROCEDURE Unload@2();
    BEGIN
      Work;
    END;

    [EventSubscriber(Codeunit,50000,OnLanded)]
    LOCAL PROCEDURE Greet@3();
    BEGIN
    END;

`)}`,
};
/** The same object in two files. */
FILES['quay.txt'] = `OBJECT Codeunit 50003 Quay
{
${codeSection(`    PROCEDURE Moor@1();
    BEGIN
      Tie;
    END;

    LOCAL PROCEDURE Tie@2();
    BEGIN
    END;

`)}`;
FILES['quay-copy.txt'] = FILES['quay.txt'];
/** Calls in unusual places. */
FILES['watch.txt'] = `OBJECT Codeunit 50002 Watch
{
${codeSection(`    VAR
      Ping@1001 : DotNet "'System'.System.Net.NetworkInformation.Ping" WITHEVENTS;
      Pier@1000 : Codeunit 50000;

    PROCEDURE Last@4();
    BEGIN
    END;

    [HandlerFunctions(Confirm1)]
    PROCEDURE TestB@5();
    BEGIN
      Confirm1;
    END;

    PROCEDURE Confirm1@6();
    BEGIN
    END;

    EVENT Ping@1001::PingCompleted@2(sender@1001 : Variant;e@1000 : Variant);
    BEGIN
      Pier.Dock;
    END;

`)}`;
const contentOf = (name: string) => withCrLf(FILES[name]);

const folder = makeTemporaryFolder();
const uriOf = (name: string) => pathToFileURL(join(folder, name)).href;
const editor = connectEditor();
editor.listen();
beforeAll(async () => {
  for (const name of Object.keys(FILES)) {
    writeFileSync(join(folder, name), contentOf(name));
  }
  await initialize(editor, [folder]);
  await editor.sendNotification('initialized', {});
  await waitUntilRead(editor);
  await openDocument(editor, uriOf('pier.txt'), contentOf('pier.txt'));
});
afterAll(() => {
  editor.dispose();
  rmSync(folder, { recursive: true, force: true });
});

const itemsAt = (line: string, word: string, file = 'pier.txt') =>
  editor.sendRequest<CallHierarchyItem[]>('textDocument/prepareCallHierarchy', {
    textDocument: { uri: uriOf(file) },
    position: positionOf(contentOf(file).split('\r\n'), line, word),
  });
async function itemAt(line: string, word: string, file?: string): Promise<CallHierarchyItem> {
  const [item] = await itemsAt(line, word, file);
  return item;
}
const textsAt = (uri: string, ranges: Range[]) => {
  const lines = contentOf(uri.slice(uri.lastIndexOf('/') + 1)).split('\r\n');
  return ranges.map(({ start, end }) => lines[start.line].slice(start.character, end.character)).join();
};
async function callersOf(item: CallHierarchyItem) {
  const calls = await editor.sendRequest<CallHierarchyIncomingCall[]>('callHierarchy/incomingCalls', { item });
  return calls.map(({ from, fromRanges }) => `${from.name} of ${from.detail}: ${textsAt(from.uri, fromRanges)}`).sort();
}
async function calledBy(item: CallHierarchyItem) {
  const calls = await editor.sendRequest<CallHierarchyOutgoingCall[]>('callHierarchy/outgoingCalls', { item });
  return calls.map(({ to, fromRanges }) => `${to.name} of ${to.detail}: ${textsAt(item.uri, fromRanges)}`).sort();
}

test('D10, F-NAV-8: callers of a function, in functions and triggers, also in files that are not open', async () => {
  expect(await callersOf(await itemAt('Land@1', 'Land'))).toEqual([
    'Codeunit 50000 Pier of triggers: Land',
    'Work of Codeunit 50001 Crew: Land',
  ]);
  expect(await callersOf(await itemAt('Check@2', 'Check'))).toEqual(['Land of Codeunit 50000 Pier: Check,Check']);
});

test('D10, DCL-046: a function calls the event, and the event its subscribers', async () => {
  expect(await calledBy(await itemAt('Land@1', 'Land'))).toEqual([
    'Check of Codeunit 50000 Pier: Check,Check',
    'OnLanded of Codeunit 50000 Pier: OnLanded',
  ]);
  const event = await itemAt('OnLanded@3', 'OnLanded');
  expect(await calledBy(event)).toEqual([
    'Greet of Codeunit 50001 Crew: OnLanded',
    'Unload of Codeunit 50001 Crew: OnLanded',
  ]);
  // The attributes of the subscribers name the event, and do not raise it (DCL-041).
  expect(await callersOf(event)).toEqual(['Land of Codeunit 50000 Pier: OnLanded']);
});

test('D10, DCL-046: from a subscriber in a file that is not open, both ways', async () => {
  const calls = await editor.sendRequest<CallHierarchyOutgoingCall[]>('callHierarchy/outgoingCalls', {
    item: await itemAt('OnLanded@3', 'OnLanded'),
  });
  const unload = calls.map(({ to }) => to).find(({ name }) => name === 'Unload');
  if (!unload) {
    throw new Error('no Unload');
  }
  expect(await calledBy(unload)).toEqual(['Work of Codeunit 50001 Crew: Work']);
  expect(await callersOf(unload)).toEqual(['OnLanded of Codeunit 50000 Pier: OnLanded']);
});

test('SEM-100: nothing for a name that is no function of the workspace', async () => {
  expect(
    await editor.sendRequest('textDocument/prepareCallHierarchy', {
      textDocument: { uri: uriOf('pier.txt') },
      position: positionOf(contentOf('pier.txt').split('\r\n'), 'MESSAGE', 'MESSAGE'),
    }),
  ).toBeNull();
});

test('D10, DCL-045: a call in the handler of an event is a call of the object, not of the function above it', async () => {
  expect(await callersOf(await itemAt('Dock@4', 'Dock'))).toEqual(['Codeunit 50002 Watch of triggers: Dock']);
});

test('D10, OBJ-062: a test that names its handler does not call it', async () => {
  await openDocument(editor, uriOf('watch.txt'), contentOf('watch.txt'));
  expect(await callersOf(await itemAt('Confirm1@6', 'Confirm1', 'watch.txt'))).toEqual([
    'TestB of Codeunit 50002 Watch: Confirm1',
  ]);
});

test('D10, OBJ-080: a local function is that of its own file, although the object stands in two', async () => {
  await openDocument(editor, uriOf('quay.txt'), contentOf('quay.txt'));
  expect(await itemsAt('Tie@2', 'Tie', 'quay.txt')).toHaveLength(1);
  const calls = await editor.sendRequest<CallHierarchyOutgoingCall[]>('callHierarchy/outgoingCalls', {
    item: await itemAt('Moor@1', 'Moor', 'quay.txt'),
  });
  expect(calls.map(({ to }) => to.uri)).toEqual([uriOf('quay.txt')]);
});

test('D10, DCL-046: from the attribute of a subscriber to a local publisher in another file', async () => {
  await openDocument(editor, uriOf('crew.txt'), contentOf('crew.txt'));
  const [event] = await itemsAt('OnLanded)]', 'OnLanded', 'crew.txt');
  expect(event).toMatchObject({ name: 'OnLanded', uri: uriOf('pier.txt') });
});
