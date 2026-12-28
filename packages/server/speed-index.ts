// Measures Q-PER-3 and Q-PER-4 (B13, C14, C16): the packaged server reads 300 MB while somebody types in an object of 3.5 MB, and starts again from its cache. Run `package` first.
import { type ChildProcess, fork } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CalDocument, K, childrenOf } from '../core/src/index.ts';
import { largeObject } from '../core/large.ts';

const FILES = 10_000;
const SIZE = 300e6;
const dir = '/tmp/export';
const whole = '/tmp/whole';
const SECONDS = 15;
const AGAIN = 3;
const MEGABYTES = 1500;
const KEY = 100;

/** Whole objects, their code made longer with functions of other objects, each with a number and name of its own. */
function make() {
  const library = 'corpus/cal-open-library/BaseApp';
  const objects: string[] = [];
  const functions: string[] = [];
  for (const f of readdirSync(library)
    .filter((n) => /\.txt$/i.test(n))
    .sort()) {
    const text = readFileSync(join(library, f), 'latin1');
    const doc = new CalDocument(text);
    if (doc.problems().length || !text.includes('OBJECT')) {
      continue; // some files of the library are blank
    }
    objects.push(text);
    for (const o of childrenOf({ node: doc.root, start: 0 })) {
      for (const s of childrenOf(o)) {
        if (s.node.kind === K.Section) {
          for (const p of childrenOf(s)) {
            if (p.node.kind === K.Function) {
              functions.push(doc.slice(p));
            }
          }
        }
      }
    }
  }
  mkdirSync(dir, { recursive: true });
  let n = 0;
  let bytes = 0;
  for (let i = 0; i < FILES; i++) {
    let text = objects[i % objects.length].replace(
      /^OBJECT (\w+) \d+ (.*)$/m,
      (_, type, name) => `OBJECT ${type} ${50000 + i} ${name.trim()} ${i}`,
    );
    const end = text.search(/[\r\n] {4}BEGIN\s+(?:\{|END\.)/) + 1;
    const wanted = (SIZE / FILES) * (0.2 + 1.6 * ((i * 0.618) % 1));
    const more: string[] = [];
    if (end > 0) {
      for (let size = text.length; size < wanted; n++) {
        const f = functions[n % functions.length].replace(/(PROCEDURE )("?)(\w+)/, `$1$2$3${n % 5000}`);
        more.push(`    ${f}\r\n\r\n`);
        size += f.length + 8;
      }
    }
    text = text.slice(0, end) + more.join('') + text.slice(end);
    bytes += text.length;
    writeFileSync(join(dir, `${i}.txt`), text, 'latin1');
  }
  return bytes;
}

interface Message {
  id?: number;
  method?: string;
  result?: { index: { state: string; files: number; objects: number; failed: number } };
  params: { version?: number };
}
const memory = (server: ChildProcess) =>
  Number(/VmHWM:\s+(\d+)/.exec(readFileSync(`/proc/${server.pid}/status`, 'utf8'))![1]) / 1024;
/** Seconds of processor time that the server has used, in all its threads: other programs on the computer change them little. */
const used = (server: ChildProcess) => {
  const f = readFileSync(`/proc/${server.pid}/stat`, 'utf8').split(') ')[1].split(' ');
  return (Number(f[11]) + Number(f[12])) / 100;
};
const p95 = (times: number[]) => times.sort((a, b) => a - b)[Math.floor(times.length * 0.95)] ?? 0;
const text = largeObject();
const line = text.split(/\r\n|\n|\r/).findIndex((l, i) => i > 30_000 && l.includes(' := '));
const character = text.split(/\r\n|\n|\r/)[line].indexOf(' := ') + 4;

async function measure(what: string, folder: string, again = false): Promise<boolean> {
  const cache = `${folder}.bin`;
  const server = fork('packages/client/dist/server.js', ['--node-ipc'], { stdio: 'inherit' });
  const answers = new Map<number, (r: Message['result']) => void>();
  const published = new Map<number, () => void>();
  let id = 0;
  let version = 1;
  server.on('message', (m: Message) => {
    if (m.id !== undefined && !m.method) {
      answers.get(m.id)?.(m.result);
      answers.delete(m.id);
    } else if (m.method === 'textDocument/publishDiagnostics') {
      published.get(m.params.version!)?.();
    }
  });
  const tell = (method: string, params: object) => server.send({ jsonrpc: '2.0', method, params });
  const ask = (method: string, params: object) =>
    new Promise<Message['result']>((done) => {
      answers.set(++id, done);
      server.send({ jsonrpc: '2.0', id, method, params });
    });
  const shown = () =>
    new Promise<void>((done) => {
      published.set(version, done);
    });
  const textDocument = { uri: 'file:///large.cal' };
  const type = async () => {
    const start = performance.now();
    const size = version % 2 ? 0 : 1;
    version++;
    const done = shown();
    tell('textDocument/didChange', {
      textDocument: { ...textDocument, version },
      contentChanges: [
        { range: { start: { line, character }, end: { line, character: character + size } }, text: size ? '' : '-' },
      ],
    });
    await done;
    return performance.now() - start;
  };
  await ask('initialize', {
    processId: process.pid,
    rootUri: null,
    capabilities: {},
    initializationOptions: { cache },
    workspaceFolders: [{ uri: `file://${folder}`, name: 'export' }],
  });
  const opened = shown();
  tell('textDocument/didOpen', { textDocument: { ...textDocument, languageId: 'cal', version, text } });
  await opened;
  for (let i = 0; i < 20; i++) {
    await type(); // warm up
  }
  const start = performance.now();
  const before = used(server);
  const keys: number[] = [];
  tell('initialized', {});
  let index: NonNullable<Message['result']>['index'];
  do {
    keys.push(await type());
    ({ index } = (await ask('cal/state', {}))!);
    await new Promise((r) => setTimeout(r, again ? 200 : 30)); // a restart is measured with somebody who types fast, reading everything with one who never rests
  } while (index.state !== 'ready');
  const seconds = (performance.now() - start) / 1000;
  const megabytes = memory(server);
  const most = Math.max(...keys);
  const usual = p95(keys);
  console.log(
    `${what}: ${index.objects} objects in ${seconds.toFixed(1)} s (${(used(server) - before).toFixed(1)} s of processor time), at most ${megabytes.toFixed(0)} MB; a key meanwhile p95 ${usual.toFixed(0)} ms, longest ${most.toFixed(0)} ms (${keys.length}); ${index.failed} files failed`,
  );
  if (again) {
    server.kill();
    return seconds < AGAIN && usual < KEY && !index.failed;
  }
  for (const from = performance.now(); !existsSync(cache) && performance.now() - from < 30_000; ) {
    await new Promise((r) => setTimeout(r, 50));
  }
  // C16: uses of a name that every file has, and of one that few have, while somebody types.
  let kept = true;
  for (const word of ['ERROR', 'GETLASTERRORTEXT']) {
    const rows = text.split(/\r\n|\n|\r/);
    const at = rows.findIndex((l) => new RegExp(`\\b${word}\\b`).test(l));
    const typed: number[] = [];
    const from = performance.now();
    let answer: unknown[] | undefined;
    void ask('textDocument/references', {
      textDocument,
      position: { line: at, character: rows[at].search(new RegExp(`\\b${word}\\b`)) + 1 },
      context: { includeDeclaration: false },
    }).then((r) => {
      answer = r as unknown as unknown[];
    });
    do {
      if (performance.now() - from > 300) {
        typed.push(await type());
      }
      await new Promise((r) => setTimeout(r, 30));
    } while (!answer);
    const usual = p95(typed);
    console.log(
      `  uses of ${word}: ${answer.length} in ${((performance.now() - from) / 1000).toFixed(1)} s; a key meanwhile p95 ${usual.toFixed(0)} ms (${typed.length}); at most ${memory(server).toFixed(0)} MB in all`,
    );
    kept &&= usual < KEY && answer.length > 0;
  }
  server.kill();
  const restarted = await measure(`${what}, again`, folder, true);
  return restarted && kept && seconds < SECONDS && megabytes < MEGABYTES && usual < KEY && !index.failed;
}
console.log(`${(make() / 1e6).toFixed(0)} MB`);
let good = await measure('10,000 files', dir);
mkdirSync(whole, { recursive: true });
for (const f of readdirSync(dir)) {
  appendFileSync(join(whole, 'all.txt'), readFileSync(join(dir, f)));
}
rmSync(dir, { recursive: true });
good = (await measure('one file', whole)) && good;
process.exit(good ? 0 : 1);
