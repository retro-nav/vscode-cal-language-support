// What the tests that speak the protocol share: an editor connected to a server in this process.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PassThrough } from 'node:stream';
import {
  type ProtocolConnection,
  StreamMessageReader,
  StreamMessageWriter,
  createConnection,
  createProtocolConnection,
} from 'vscode-languageserver/node';
import { serve } from '../src/main.ts';

export const WORKER = resolve('packages/server/src/worker.ts');
export const SEEKER = resolve('packages/server/src/seeker.ts');

export const newFolder = () => mkdtempSync(join(tmpdir(), 'cal-'));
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
export async function workspaceRead(editor: ProtocolConnection) {
  for (;;) {
    const { index } = await editor.sendRequest<{ index: { state: string } }>('cal/state', {});
    if (index.state === 'ready') {
      return;
    }
    await new Promise((next) => setTimeout(next, 20));
  }
}
