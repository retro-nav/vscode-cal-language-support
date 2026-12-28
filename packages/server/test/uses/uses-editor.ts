// What the tests of uses and links share: an editor on the folder of uses-fixtures.ts. A place is written as `file line:character`.
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, expect } from 'vitest';
import type { Location } from 'vscode-languageserver/node';
import { connectEditor, fileNameOf, initialize, makeTemporaryFolder, openDocument, waitUntilRead } from '../editor.ts';
import { FILES, contentOf, positionOfPlace } from './uses-fixtures.ts';

const folder = makeTemporaryFolder();
const messages: string[] = [];
export const editor = connectEditor();
editor.onRequest('window/showMessageRequest', ({ message }: { message: string }) => {
  messages.push(message);
  return null;
});
editor.listen();

beforeAll(async () => {
  for (const name of Object.keys(FILES)) {
    writeFileSync(join(folder, name), contentOf(name));
  }
  await initialize(editor, [folder]);
  await editor.sendNotification('initialized', {});
  await waitUntilRead(editor);
});
afterAll(() => {
  editor.dispose();
  rmSync(folder, { recursive: true, force: true });
});

export const uriOf = (name: string) => pathToFileURL(join(folder, name)).href;
export const openFile = (name: string) => openDocument(editor, uriOf(name), contentOf(name));
export const closeFile = (name: string) =>
  editor.sendNotification('textDocument/didClose', { textDocument: { uri: uriOf(name) } });

/** The parameters of a question about a place. */
export const atPlace = (place: string) => ({
  textDocument: { uri: uriOf(place.slice(0, place.indexOf(' '))) },
  position: positionOfPlace(place),
});
export const placesOf = (locations: Location[] | null) =>
  (locations ?? []).map(({ uri, range: { start } }) => `${fileNameOf(uri)} ${start.line}:${start.character}`).sort();

/** The places that a request such as `textDocument/definition` leads to. */
export const placesFrom = async (method: string, place: string) =>
  placesOf(await editor.sendRequest<Location[] | null>(method, atPlace(place)));

export async function usesOf(place: string, includeDeclaration = false): Promise<string[]> {
  const locations = await editor.sendRequest<Location[] | null>('textDocument/references', {
    ...atPlace(place),
    context: { includeDeclaration },
  });
  expect(messages).toEqual([]);
  return placesOf(locations);
}
