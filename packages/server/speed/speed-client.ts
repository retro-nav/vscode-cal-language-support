// An editor for the measurements: it speaks to the packaged server in a process of its own. Run `package` first.
import { type ChildProcess, fork } from 'node:child_process';

const SERVER = 'packages/client/dist/server.js';

export interface Position {
  line: number;
  character: number;
}
export interface Change {
  range: { start: Position; end: Position };
  text: string;
}
interface Message {
  id?: number;
  method?: string;
  result?: unknown;
  params: { version?: number; diagnostics: unknown[] };
}

export const linesOf = (text: string) => text.split(/\r\n|\n|\r/); // the library has every kind

/** Sorts the times. */
export function percentile(times: number[], part: number): number {
  times.sort((a, b) => a - b);
  return times[Math.floor(times.length * part)] ?? 0;
}

export const inLine = (line: number, from: number, to: number, text: string): Change => ({
  range: { start: { line, character: from }, end: { line, character: to } },
  text,
});

export class SpeedClient {
  readonly server: ChildProcess;
  private readonly answers = new Map<number, (result: unknown) => void>();
  private readonly published = new Map<number, (diagnostics: unknown[]) => void>();
  private lastId = 0;
  /** One count for all documents, so that a version names the change that its diagnostics belong to. */
  private version = 0;

  constructor() {
    this.server = fork(SERVER, ['--node-ipc'], { stdio: 'inherit' });
    this.server.on('message', (message: Message) => this.received(message));
    this.server.on('exit', (code) => {
      console.error(`the server stopped: ${code}`);
      process.exit(1);
    });
  }
  private received({ id, method, result, params }: Message) {
    if (id !== undefined && !method) {
      this.answers.get(id)?.(result);
      this.answers.delete(id);
    } else if (method === 'textDocument/publishDiagnostics' && params.version !== undefined) {
      this.published.get(params.version)?.(params.diagnostics);
      this.published.delete(params.version);
    }
  }
  ask<T>(method: string, params: object): Promise<T> {
    return new Promise((resolve) => {
      const id = ++this.lastId;
      this.answers.set(id, (result) => resolve(result as T));
      this.server.send({ jsonrpc: '2.0', id, method, params });
    });
  }
  tell(method: string, params: object) {
    this.server.send({ jsonrpc: '2.0', method, params });
  }
  /** The problems that the server shows for the opened text. */
  open(uri: string, text: string): Promise<unknown[]> {
    const version = ++this.version;
    const shown = this.diagnosticsOf(version);
    this.tell('textDocument/didOpen', { textDocument: { uri, languageId: 'cal', version, text } });
    return shown;
  }
  /** The problems that the server shows for the changed text. */
  change(uri: string, contentChanges: Change[]): Promise<unknown[]> {
    const version = ++this.version;
    const shown = this.diagnosticsOf(version);
    this.tell('textDocument/didChange', { textDocument: { uri, version }, contentChanges });
    return shown;
  }
  /** Until the server has looked for problems that depend on names, and shows the last text again. */
  searched(): Promise<unknown[]> {
    return this.diagnosticsOf(this.version);
  }
  stop() {
    this.server.removeAllListeners('exit');
    this.server.kill();
  }
  private diagnosticsOf(version: number): Promise<unknown[]> {
    return new Promise((resolve) => {
      this.published.set(version, resolve);
    });
  }
}
