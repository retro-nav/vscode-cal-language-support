// What the tests that speak the protocol share: an editor connected to a server in this process.
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PassThrough } from 'node:stream';
import { pathToFileURL } from 'node:url';
import {
  type InitializeResult,
  type Position,
  type ProtocolConnection,
  StreamMessageReader,
  StreamMessageWriter,
  createConnection,
  createProtocolConnection,
} from 'vscode-languageserver/node';
import { serve } from '../src/main.ts';
import { normalized } from '../src/workspace/paths.ts';

export const WORKER = resolve('packages/server/src/workspace/worker.ts');
export const SEEKER = resolve('packages/server/src/search/seeker.ts');

/** Its path is written as the server writes paths. */
export const makeTemporaryFolder = () => normalized(realpathSync.native(mkdtempSync(join(tmpdir(), 'cal-'))));
/** Windows deletes no file that a thread still reads. */
export const removeFolder = (folder: string) =>
  rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
export const withCrLf = (text: string) => text.replaceAll('\n', '\r\n');

/** The caller registers its handlers first, and then calls `listen`. */
export function connectEditor(seeker = SEEKER, patience?: number): ProtocolConnection {
  const toServer = new PassThrough();
  const toEditor = new PassThrough();
  serve(
    createConnection(new StreamMessageReader(toServer), new StreamMessageWriter(toEditor)),
    WORKER,
    seeker,
    patience,
  );
  return createProtocolConnection(new StreamMessageReader(toEditor), new StreamMessageWriter(toServer));
}

/** On a busy computer reading takes longer than an answer waits; what is said then is no part of these tests. */
export async function waitUntilRead(editor: ProtocolConnection) {
  for (;;) {
    const { index } = await editor.sendRequest<{ index: { state: string } }>('cal/state', {});
    if (index.state === 'ready') {
      return;
    }
    await new Promise((next) => setTimeout(next, 20));
  }
}

export const initialize = (editor: ProtocolConnection, folders: string[], capabilities: object = {}) =>
  editor.sendRequest<InitializeResult>('initialize', {
    processId: null,
    rootUri: null,
    capabilities,
    workspaceFolders: folders.map((folder) => ({ uri: pathToFileURL(folder).href, name: 'x' })),
  });

export const openDocument = (editor: ProtocolConnection, uri: string, text: string) =>
  editor.sendNotification('textDocument/didOpen', { textDocument: { uri, languageId: 'cal', version: 1, text } });

/** The first line that holds this text. */
export function lineWith(lines: string[], text: string): number {
  const line = lines.findIndex((candidate) => candidate.includes(text));
  if (line < 0) {
    throw new Error(`no line with ${text}`);
  }
  return line;
}

/** The beginning of `word` in the first line that holds `lineText`; `nth` counts the word in that line, from 0. */
export function positionOf(lines: string[], lineText: string, word: string, nth = 0): Position {
  const line = lineWith(lines, lineText);
  let character = -1;
  for (let i = 0; i <= nth; i++) {
    character = lines[line].indexOf(word, character + 1);
    if (character < 0) {
      throw new Error(`no ${word} in ${lineText}`);
    }
  }
  return { line, character };
}

export const fileNameOf = (uri: string) => uri.slice(uri.lastIndexOf('/') + 1);

/** The text without the cursor `│`, and where it stood. */
export function readCursor(marked: string): { text: string; position: Position } {
  const linesBefore = marked.slice(0, marked.indexOf('│')).split('\n');
  return {
    text: marked.replace('│', ''),
    position: { line: linesBefore.length - 1, character: linesBefore[linesBefore.length - 1].length },
  };
}
