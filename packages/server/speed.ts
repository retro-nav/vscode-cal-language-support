// Measures Q-PER-1 as an editor sees it: from the change to the diagnostics, through the packaged server in a process of its own.
import { fork } from 'node:child_process';
import { largeObject } from '../core/large.ts';

const BUDGET = 100;
const text = largeObject(), lines = text.split(/\r\n|\n|\r/); // the library has both kinds
const spots = lines.map((l, i) => [i, l.indexOf(' := ') + 4]).filter(([, c]) => c > 3);
const everywhere = lines.map((l, i) => [i, (i * 7) % (l.length + 1)]);
const server = fork('packages/client/dist/server.js', ['--node-ipc'], { stdio: 'inherit' });

interface Message { id?: number; method?: string; result?: unknown; params: { version?: number; diagnostics: unknown[] } }
const answers = new Map<number, () => void>(), published = new Map<number, (diagnostics: unknown[]) => void>();
let id = 0, version = 1;
server.on('message', (m: Message) => {
  if (m.id !== undefined) { answers.get(m.id)?.(); answers.delete(m.id); }
  else if (m.method === 'textDocument/publishDiagnostics') published.get(m.params.version!)?.(m.params.diagnostics);
});
server.on('exit', code => { console.error(`the server stopped: ${code}`); process.exit(1); });
const ask = (method: string, params: object) => new Promise<void>(done => { answers.set(++id, done); server.send({ jsonrpc: '2.0', id, method, params }); });
const tell = (method: string, params: object) => server.send({ jsonrpc: '2.0', method, params });
const diagnostics = (of: number) => new Promise<unknown[]>(done => { published.set(of, done); });
const report = (name: string, times: number[]) => { times.sort((a, b) => a - b); const p95 = times[Math.floor(times.length * 0.95)]; console.log(`${name}: median ${times[times.length >> 1].toFixed(0)} ms, p95 ${p95.toFixed(0)} ms (${times.length})`); return p95; };

await ask('initialize', { processId: process.pid, rootUri: null, capabilities: {}, initializationOptions: { problemsOff: [] } });
tell('initialized', {});
const textDocument = { uri: 'file:///large.cal' };
let start = performance.now();
const first = diagnostics(1);
tell('textDocument/didOpen', { textDocument: { ...textDocument, languageId: 'cal', version, text } });
console.log(`${(text.length / 1e6).toFixed(1)} million characters; opened with ${(await first).length} problems after ${(performance.now() - start).toFixed(0)} ms`);

/** Types at places spread over the whole object, asks for what VS Code asks for after each change, and takes the text out again. */
async function type(what: string, count: number, places = spots) {
  const shown: number[] = [], outlined: number[] = [];
  const change = (line: number, from: number, to: number, text: string) => {
    const done = diagnostics(++version);
    tell('textDocument/didChange', { textDocument: { ...textDocument, version }, contentChanges: [{ range: { start: { line, character: from }, end: { line, character: to } }, text }] });
    return done;
  };
  for (let i = 0; i < count; i++) {
    const [line, at] = places[Math.floor(places.length * ((i * 0.618) % 0.98))];
    start = performance.now();
    const done = change(line, at, at, what);
    const others = Promise.all([ask('textDocument/documentSymbol', { textDocument }), ask('textDocument/foldingRange', { textDocument })]).then(() => outlined.push(performance.now() - start));
    await done; shown.push(performance.now() - start);
    await others;
    await change(line, at, at + what.length, '');
  }
  return { shown, outlined };
}
await type('1 + ', 10); // warm up
const plain = await type('1 + ', 120), comment = await type('{', 40), any = await type('x', 120, everywhere);
const worst = Math.max(report('one key anywhere, until its problems are shown', any.shown), report('one key, until its problems are shown', plain.shown), report('opening a comment, until its problems are shown', comment.shown));
report('one key, until outline and folding are there too', plain.outlined);
server.removeAllListeners('exit');
server.kill();
process.exit(worst < BUDGET ? 0 : 1);
