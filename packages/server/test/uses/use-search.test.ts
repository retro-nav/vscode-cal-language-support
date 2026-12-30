// The search for uses as a whole: its progress, how it stops, and files that are large or cannot be read (C16; RES-020).
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test } from 'vitest';
import type { Location } from 'vscode-languageserver/node';
import { CalDocument, Meanings, identity } from '@cal/core';
import { findUsesInFiles, Index, LARGE_FILE_BYTES } from '@cal/workspace';
import {
  SEEKER,
  WORKER,
  connectEditor,
  initialize,
  makeTemporaryFolder,
  openDocument,
  waitUntilRead,
  removeFolder,
} from '../editor.ts';
import { TABLE_WITH_GO, callerOfGo, contentOf, marksIn, positionOfPlace } from './uses-fixtures.ts';

/** How a place is used, as the seeker writes it: declared there, and nothing else. */
const DECLARED = 1;

test('C16: a search shows its progress, and can be stopped', async () => {
  const folder = makeTemporaryFolder();
  const progress: { kind: string; title?: string; cancellable?: boolean }[] = [];
  const messages: string[] = [];
  const files = 400;
  const callsPerFile = 200;
  const editor = connectEditor(SEEKER, 0);
  let stopNext = false;
  editor.onRequest('window/workDoneProgress/create', () => null);
  editor.onRequest('window/showMessageRequest', ({ message }: { message: string }) => {
    messages.push(message);
    return null;
  });
  editor.onNotification('$/progress', ({ token, value }: { token: string; value: (typeof progress)[number] }) => {
    if (!value.kind || (progress.length === 0 && value.title !== 'C/AL')) {
      return;
    }
    progress.push(value);
    if (stopNext && value.kind === 'begin') {
      void editor.sendNotification('window/workDoneProgress/cancel', { token });
    }
  });
  editor.listen();
  try {
    const tableUri = pathToFileURL(join(folder, 'table.txt')).href;
    writeFileSync(join(folder, 'table.txt'), TABLE_WITH_GO);
    for (let i = 1; i <= files; i++) {
      writeFileSync(join(folder, `${i}.txt`), callerOfGo(i, '      T.Go;\n'.repeat(callsPerFile)));
    }
    await initialize(editor, [folder], { window: { workDoneProgress: true } });
    await editor.sendNotification('initialized', {});
    await waitUntilRead(editor);
    await openDocument(editor, tableUri, TABLE_WITH_GO);
    const search = () =>
      editor.sendRequest<Location[]>('textDocument/references', {
        textDocument: { uri: tableUri },
        position: { line: 4, character: 14 },
        context: { includeDeclaration: false },
      });
    const count = (wanted: string) => progress.filter(({ kind }) => kind === wanted).length;
    await expect.poll(() => count('begin') - count('end'), { timeout: 5000 }).toBe(0);
    progress.length = 0;
    expect(await search()).toHaveLength(files * callsPerFile);
    await expect.poll(() => progress.at(-1)?.kind).toBe('end');
    expect(progress[0]).toMatchObject({ kind: 'begin', message: 'Looking for uses', cancellable: true });
    expect(messages).toEqual([]);
    stopNext = true;
    expect((await search()).length).toBeLessThan(files * callsPerFile);
    expect(messages).toEqual([expect.stringContaining('the search was stopped')]);
  } finally {
    editor.dispose();
    removeFolder(folder);
  }
});

test('RES-020: a list says that something could not be read', async () => {
  const folder = makeTemporaryFolder();
  const messages: string[] = [];
  const boatUri = pathToFileURL(join(folder, 'boat.txt')).href;
  const editor = connectEditor();
  editor.onRequest('window/showMessageRequest', ({ message }: { message: string }) => {
    messages.push(message);
    return null;
  });
  editor.listen();
  try {
    writeFileSync(join(folder, 'boat.txt'), contentOf('boat.txt'));
    await initialize(editor, [folder, join(folder, 'gone')]);
    await editor.sendNotification('initialized', {});
    await waitUntilRead(editor);
    await openDocument(editor, boatUri, contentOf('boat.txt'));
    const list = await editor.sendRequest<Location[]>('textDocument/references', {
      textDocument: { uri: boatUri },
      position: positionOfPlace(marksIn('boat.txt', '»')[0]),
      context: { includeDeclaration: false },
    });
    expect(list.length).toBeGreaterThan(0);
    expect(messages).toEqual([expect.stringContaining('1 file could not be searched')]);
    const rename = editor.sendRequest('textDocument/rename', {
      textDocument: { uri: boatUri },
      position: positionOfPlace(marksIn('boat.txt', '»')[0]),
      newName: 'Full Name',
    });
    await expect(rename).rejects.toThrow(`may be used there: ${join(folder, 'gone')}`);
  } finally {
    editor.dispose();
    removeFolder(folder);
  }
});

test('RES-020: when a search cannot run at all, the log says why', async () => {
  const folder = makeTemporaryFolder();
  const messages: string[] = [];
  const log: string[] = [];
  const boatUri = pathToFileURL(join(folder, 'boat.txt')).href;
  const program = join(folder, 'broken.mjs');
  writeFileSync(program, "throw new Error('of another version');");
  const editor = connectEditor(program);
  editor.onRequest('window/showMessageRequest', ({ message }: { message: string }) => {
    messages.push(message);
    return null;
  });
  editor.onNotification('window/logMessage', ({ message }: { message: string }) => {
    log.push(message);
  });
  editor.listen();
  try {
    writeFileSync(join(folder, 'boat.txt'), contentOf('boat.txt'));
    await initialize(editor, [folder]);
    await editor.sendNotification('initialized', {});
    await waitUntilRead(editor);
    await openDocument(editor, boatUri, contentOf('boat.txt'));
    await editor.sendRequest<Location[]>('textDocument/references', {
      textDocument: { uri: boatUri },
      position: positionOfPlace(marksIn('boat.txt', '»')[0]),
      context: { includeDeclaration: false },
    });
    expect(messages).toEqual([expect.stringContaining('1 file could not be searched; the output C/AL says why')]);
    expect(log).toContainEqual(expect.stringContaining('of another version'));
  } finally {
    editor.dispose();
    removeFolder(folder);
  }
});

test('RES-020: uses in a file of 16 MB and more, which several threads share, have the right lines', async () => {
  const folder = makeTemporaryFolder();
  const path = join(folder, 'all.txt');
  const index = new Index(WORKER);
  try {
    const comments = `      // ${'x'.repeat(200)}\n`.repeat(400);
    const largeCaller = (id: number) => callerOfGo(id, `${comments}      T.Go;\n`);
    const callers = Math.ceil(LARGE_FILE_BYTES / largeCaller(1).length) + 5;
    const text = TABLE_WITH_GO + Array.from({ length: callers }, (_, i) => largeCaller(i + 1)).join('');
    writeFileSync(path, text);
    await index.start([folder]);
    expect(await index.ready(20_000)).toBe(true);
    const search = {
      identity: identity(
        new Meanings(new CalDocument(TABLE_WITH_GO), index).at(TABLE_WITH_GO.indexOf('Go@1'))!,
      ) as string,
      words: ['go'],
      open: new Map<string, string>(),
    };
    const { uses, failed } = await findUsesInFiles(index, SEEKER, search, { stopped: () => false, progress: () => {} });
    expect(failed.size).toBe(0);
    expect(uses.map(({ file }) => file)).toEqual([path]);
    const callingLines = uses[0].places.filter(([, , , howUsed]) => howUsed !== DECLARED).map(([line]) => line);
    expect(callingLines).toEqual(
      text.split('\r\n').flatMap((lineText, line) => (lineText.includes('T.Go;') ? [line] : [])),
    );
  } finally {
    index.stop();
    removeFolder(folder);
  }
});
