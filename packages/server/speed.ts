// Measures Q-PER-1 as an editor sees it: from the change to the diagnostics, through the packaged server in a process of its own.
import { fork } from 'node:child_process';
import { largeObject, largeTable } from '../core/large.ts';

const BUDGET = 100;
const text = largeObject();
const lines = text.split(/\r\n|\n|\r/); // the library has both kinds
const spots = lines.map((l, i) => [i, l.indexOf(' := ') + 4]).filter(([, c]) => c > 3);
const everywhere = lines.map((l, i) => [i, (i * 7) % (l.length + 1)]);
const server = fork('packages/client/dist/server.js', ['--node-ipc'], { stdio: 'inherit' });

interface Message {
  id?: number;
  method?: string;
  result?: unknown;
  params: { version?: number; diagnostics: unknown[] };
}
const answers = new Map<number, () => void>();
const published = new Map<number, (diagnostics: unknown[]) => void>();
let id = 0;
let version = 1;
server.on('message', (m: Message) => {
  if (m.id !== undefined) {
    answers.get(m.id)?.();
    answers.delete(m.id);
  } else if (m.method === 'textDocument/publishDiagnostics') {
    published.get(m.params.version!)?.(m.params.diagnostics);
  }
});
server.on('exit', (code) => {
  console.error(`the server stopped: ${code}`);
  process.exit(1);
});
const ask = (method: string, params: object) =>
  new Promise<void>((done) => {
    answers.set(++id, done);
    server.send({ jsonrpc: '2.0', id, method, params });
  });
const tell = (method: string, params: object) => server.send({ jsonrpc: '2.0', method, params });
const diagnostics = (of: number) =>
  new Promise<unknown[]>((done) => {
    published.set(of, done);
  });
const report = (name: string, times: number[]) => {
  times.sort((a, b) => a - b);
  const p95 = times[Math.floor(times.length * 0.95)];
  console.log(`${name}: median ${times[times.length >> 1].toFixed(0)} ms, p95 ${p95.toFixed(0)} ms (${times.length})`);
  return p95;
};

await ask('initialize', {
  processId: process.pid,
  rootUri: null,
  capabilities: {},
  initializationOptions: {
    problemsOff: [],
    hints: { parameterNames: 'all', optionNumbers: true, withRecords: true, temporaryRecords: true },
  },
});
tell('initialized', {});
const textDocument = { uri: 'file:///large.cal' };
let start = performance.now();
const first = diagnostics(1);
tell('textDocument/didOpen', { textDocument: { ...textDocument, languageId: 'cal', version, text } });
console.log(
  `${(text.length / 1e6).toFixed(1)} million characters; opened with ${(await first).length} problems after ${(performance.now() - start).toFixed(0)} ms`,
);

/** Types at places spread over the whole object, asks for what VS Code asks for after each change, and takes the text out again. */
async function type(what: string, count: number, places = spots) {
  const shown: number[] = [];
  const outlined: number[] = [];
  const change = (line: number, from: number, to: number, text: string) => {
    const done = diagnostics(++version);
    tell('textDocument/didChange', {
      textDocument: { ...textDocument, version },
      contentChanges: [{ range: { start: { line, character: from }, end: { line, character: to } }, text }],
    });
    return done;
  };
  for (let i = 0; i < count; i++) {
    const [line, at] = places[Math.floor(places.length * ((i * 0.618) % 0.98))];
    start = performance.now();
    const done = change(line, at, at, what);
    const others = Promise.all([
      ask('textDocument/documentSymbol', { textDocument }),
      ask('textDocument/foldingRange', { textDocument }),
    ]).then(() => outlined.push(performance.now() - start));
    await done;
    shown.push(performance.now() - start);
    await others;
    await change(line, at, at + what.length, '');
  }
  return { shown, outlined };
}
await type('1 + ', 10); // warm up
const plain = await type('1 + ', 120);
const comment = await type('{', 40);
const any = await type('x', 120, everywhere);
const worst = Math.max(
  report('one key anywhere, until its problems are shown', any.shown),
  report('one key, until its problems are shown', plain.shown),
  report('opening a comment, until its problems are shown', comment.shown),
);
report('one key, until outline and folding are there too', plain.outlined);

// What the editor asks about names: directly after a key, when nothing is known any more, and with the cursor going round (Q-PER-2, B14).
const place = (n: number) => {
  const [line, character] = spots[Math.floor(spots.length * ((n * 0.618) % 0.98))];
  return { line, character };
};
async function asked(name: string, method: string, params: (n: number) => object, budget: number, keys: boolean) {
  const times: number[] = [];
  for (let i = 0; i < 100; i++) {
    if (keys) {
      const { line, character } = place(i);
      const done = diagnostics(++version);
      tell('textDocument/didChange', {
        textDocument: { ...textDocument, version },
        contentChanges: [
          {
            range: { start: { line, character }, end: { line, character: character + (i % 2) } },
            text: i % 2 ? '' : ' ',
          },
        ],
      });
      await done;
    }
    start = performance.now();
    await ask(method, { textDocument, ...params(i) });
    times.push(performance.now() - start);
  }
  if (report(`${name}${keys ? ', directly after a key' : ''}`, times) > budget) {
    slow++;
  }
}
let slow = 0;
const position = (n: number) => ({ position: place(n) });
const screen = (n: number) => {
  const { line } = place(n);
  return { range: { start: { line: Math.max(0, line - 30), character: 0 }, end: { line: line + 30, character: 0 } } };
};
for (const keys of [false, true]) {
  await asked('hover', 'textDocument/hover', position, 50, keys);
  await asked('definition', 'textDocument/definition', position, 50, keys);
  await asked('colours of one screen', 'textDocument/semanticTokens/range', screen, BUDGET, keys);
  await asked('hints of one screen', 'textDocument/inlayHint', screen, BUDGET, keys);
  await asked('completion of a bare name', 'textDocument/completion', position, BUDGET, keys);
  await asked('occurrences', 'textDocument/documentHighlight', position, 250, keys);
}

// A table: the places outside code, and Replace All in every field at once.
const table = largeTable();
const other = { uri: 'file:///table.cal' };
const send = (contentChanges: object[]) => {
  const done = diagnostics(++version);
  start = performance.now();
  tell('textDocument/didChange', { textDocument: { ...other, version }, contentChanges });
  return done.then((d) => {
    if (d.length) {
      throw new Error('the change made a problem');
    }
    return performance.now() - start;
  });
};
const opened = diagnostics(++version);
tell('textDocument/didOpen', { textDocument: { ...other, languageId: 'cal', version, text: table.text } });
await opened;
const tableLines = table.text.split(/\r\n|\n|\r/);
const outside: number[] = [];
for (const [name, at] of Object.entries(table.places)) {
  const before = table.text.slice(0, at).split(/\r\n|\n|\r/);
  const line = before.length - 1;
  const character = before[line].length;
  const times: number[] = [];
  for (let i = 0; i < 20; i++) {
    times.push(await send([{ range: { start: { line, character }, end: { line, character } }, text: 'x' }]));
    times.push(
      await send([{ range: { start: { line, character }, end: { line, character: character + 1 } }, text: '' }]),
    );
  }
  outside.push(report(`one key in ${name}, until its problems are shown`, times));
}
{
  // one key in the name of a field, then a hover in the table's code
  const before = table.text.slice(0, table.places['the name of a field']).split(/\r\n|\n|\r/);
  const line = before.length - 1;
  const character = before[line].length;
  const times: number[] = [];
  const code = tableLines
    .map((l, i) => [i, l.indexOf(' := ') - 1])
    .filter(([i, c]) => c > 0 && i > tableLines.length / 2);
  for (let i = 0; i < 110; i++) {
    await send([
      { range: { start: { line, character }, end: { line, character: character + (i % 2) } }, text: i % 2 ? '' : 'x' },
    ]);
    const [at, column] = code[(i * 97) % code.length];
    start = performance.now();
    await ask('textDocument/hover', { textDocument: other, position: { line: at, character: column } });
    if (i >= 10) {
      times.push(performance.now() - start);
    }
  }
  if (report('hover in a table, directly after a key', times) > 50) {
    slow++;
  }
}
const everyField = tableLines
  .flatMap((l, line) => {
    const c = l.indexOf(';Code20 ');
    return c < 0
      ? []
      : [{ range: { start: { line, character: c + 1 }, end: { line, character: c + 7 } }, text: 'Code30' }];
  })
  .reverse();
console.log(`Replace All, ${everyField.length} changes: ${(await send(everyField)).toFixed(0)} ms`);
server.removeAllListeners('exit');
server.kill();
process.exit(Math.max(worst, ...outside) < BUDGET && !slow ? 0 : 1);
