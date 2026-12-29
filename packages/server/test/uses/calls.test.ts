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

async function itemAt(line: string, word: string): Promise<CallHierarchyItem> {
  const [item] = await editor.sendRequest<CallHierarchyItem[]>('textDocument/prepareCallHierarchy', {
    textDocument: { uri: uriOf('pier.txt') },
    position: positionOf(contentOf('pier.txt').split('\r\n'), line, word),
  });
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
