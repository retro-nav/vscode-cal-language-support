// One file has several addresses, and which one comes depends on the system and on the program that writes it (Q-COR-4).
import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test } from 'vitest';
import type { Location } from 'vscode-languageserver/node';
import { fileOf } from '../src/workspace/index.ts';
import { connectEditor, makeTemporaryFolder, openDocument, positionOf, removeFolder, waitUntilRead } from './editor.ts';
import { TABLE_WITH_GO, callerOfGo } from './uses/uses-fixtures.ts';

type Spelling = [name: string, addressOf: (path: string) => string];
const usual = (path: string) => pathToFileURL(path).href;
const EVERYWHERE: Spelling[] = [
  ['as Node writes it', usual],
  [
    'as VS Code writes it',
    (path) =>
      usual(path)
        .replaceAll(',', '%2C')
        .replace(/^file:\/\/\/([a-z]):/i, 'file:///$1%3A'),
  ],
];
/** The share is the drive itself, as every Windows offers it to administrators. Addresses may not name `localhost`: it is left out of them. */
const BY_SYSTEM: { [platform in NodeJS.Platform]?: Spelling[] } = {
  win32: [
    ['with a large drive letter', (path) => usual(path).replace(/^file:\/\/\/[a-z]/, (start) => start.toUpperCase())],
    ['on a network share', (path) => usual(path.replace(/^([a-z]):/i, '\\\\127.0.0.1\\$1$$'))],
  ],
  darwin: [['with letters and their marks apart', (path) => usual(path.normalize('NFD'))]],
};
const CALLER = callerOfGo(50001, '      T.Go;\r\n');
const CALLED_TWICE = callerOfGo(50001, '      T.Go;\r\n      T.Go;\r\n');

test.each([...EVERYWHERE, ...(BY_SYSTEM[process.platform] ?? [])])(
  'Q-COR-4: an address %s leads to the same file',
  async (_, addressOf) => {
    const root = makeTemporaryFolder();
    const folder = join(root, 'Größe, 100%');
    const table = join(folder, 'table.txt');
    const caller = join(folder, 'caller.TXT');
    mkdirSync(folder);
    writeFileSync(table, TABLE_WITH_GO);
    writeFileSync(caller, CALLER);
    const editor = connectEditor();
    editor.listen();
    try {
      await editor.sendRequest('initialize', {
        processId: null,
        rootUri: null,
        capabilities: {},
        workspaceFolders: [{ uri: addressOf(folder), name: 'x' }],
      });
      await editor.sendNotification('initialized', {});
      await waitUntilRead(editor);
      // The unsaved text has one call more than the file: were they two files to the server, it would find three.
      await openDocument(editor, addressOf(caller), CALLED_TWICE);
      const place = {
        textDocument: { uri: addressOf(caller) },
        position: positionOf(CALLED_TWICE.split('\r\n'), 'T.Go', 'Go'),
      };
      const uses = await editor.sendRequest<Location[]>('textDocument/references', {
        ...place,
        context: { includeDeclaration: false },
      });
      expect(uses.map(({ uri }) => uri)).toEqual([addressOf(caller), addressOf(caller)]);
      const definition = await editor.sendRequest<Location | Location[]>('textDocument/definition', place);
      expect([definition].flat().map(({ uri }) => fileOf(uri))).toEqual([fileOf(addressOf(table))]);
      unlinkSync(table);
      await editor.sendNotification('workspace/didChangeWatchedFiles', {
        changes: [{ uri: addressOf(table), type: 3 }],
      });
      const { index } = await editor.sendRequest<{ index: { files: number } }>('cal/state', {});
      expect(index.files).toBe(1);
    } finally {
      editor.dispose();
      removeFolder(root);
    }
  },
);
