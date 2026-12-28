// The server through its protocol: what an editor sends, and what it gets back.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PassThrough } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { afterAll, expect, test } from 'vitest';
import {
  StreamMessageReader,
  StreamMessageWriter,
  createConnection,
  createProtocolConnection,
} from 'vscode-languageserver/node';
import { problems } from '@cal/core';
import { serve } from '../src/main.ts';

interface Range {
  start: { line: number; character: number };
  end: { line: number; character: number };
}
interface Problem {
  code: string;
  range: Range;
  codeDescription: { href: string };
  message: string;
}

const [up, down] = [new PassThrough(), new PassThrough()];
serve(
  createConnection(new StreamMessageReader(up), new StreamMessageWriter(down)),
  resolve('packages/server/src/worker.ts'),
  '',
);
const editor = createProtocolConnection(new StreamMessageReader(down), new StreamMessageWriter(up));
const published = new Map<string, { version?: number; diagnostics: Problem[] }>();
editor.onNotification(
  'textDocument/publishDiagnostics',
  (p: { uri: string; version?: number; diagnostics: Problem[] }) => {
    published.set(p.uri, p);
  },
);
editor.listen();
afterAll(() => editor.dispose());

const ask = <T>(method: string, params: unknown) => editor.sendRequest<T>(method, params);
const tell = (method: string, params: unknown) => editor.sendNotification(method, params as object);
/** Messages are answered in order: after this answer, everything sent before it has been worked on. */
const settle = () => ask('cal/state', {});
const ready = ask('initialize', {
  processId: null,
  rootUri: null,
  capabilities: {},
  initializationOptions: { problemsOff: ['unclosed-text'] },
}).then(() => tell('initialized', {}));
async function show(uri: string, text: string) {
  await ready;
  await tell('textDocument/didOpen', { textDocument: { uri, languageId: 'cal', version: 1, text } });
  await settle();
  return published.get(uri)!.diagnostics;
}
const body = (...lines: string[]) =>
  [
    'OBJECT Codeunit 50000 Case',
    '{',
    '  CODE',
    '  {',
    '    PROCEDURE Run@1();',
    '    BEGIN',
    ...lines.map((l) => `      ${l}`),
    '    END;',
    '',
    '    BEGIN',
    '    END.',
    '  }',
    '}',
    '',
  ].join('\r\n');
const configure = async (off: string[]) => {
  await tell('workspace/didChangeConfiguration', { settings: { cal: { problems: { off } } } });
  await settle();
};

test('F-DIA-6: a problem that is switched off is not shown, from the start and after a change of the setting', async () => {
  const uri = 'file:///off.cal';
  const text = body("a := 'x", 'IF b THEN c := 1; ELSE d := 1;');
  const codes = () => published.get(uri)!.diagnostics.map((d) => d.code);
  await show(uri, text);
  expect(codes()).toEqual(['semicolon-before-else']);
  await configure([]);
  expect(codes()).toEqual(['unclosed-text', 'semicolon-before-else']);
  await configure(['unclosed-text', 'semicolon-before-else']);
  expect(codes()).toEqual([]);
  await configure([]);
});

test('F-DIA-6: the link of every problem leads to a chapter that has its rule, and the setting offers every problem', async () => {
  const [d] = await show('file:///link.cal', body('IF b THEN c := 1; ELSE d := 1;'));
  const root = 'https://github.com/retro-nav/vscode-cal-language-support/blob/main/';
  expect(d.codeDescription.href.startsWith(root)).toBe(true);
  expect(readFileSync(d.codeDescription.href.slice(root.length), 'utf8')).toContain(
    `**${problems['semicolon-before-else'].rule}**`,
  );
  const chapters = readFileSync('packages/server/src/handlers/problems.ts', 'utf8');
  for (const [code, { rule }] of Object.entries(problems)) {
    const file = new RegExp(`${rule.slice(0, 3)}: '([^']+)'`).exec(chapters)?.[1];
    expect(readFileSync(`docs/language/${file}.md`, 'utf8'), code).toContain(`**${rule}**`);
  }
  const offered = JSON.parse(readFileSync('packages/client/package.json', 'utf8')).contributes.configuration.properties[
    'cal.problems.off'
  ].items.enum;
  expect([...offered].sort()).toEqual(Object.keys(problems).sort());
});

test.each([
  'file:///c%3A/NAV%20Objects/Gr%C3%B6%C3%9Fe%2C%20100%25.txt',
  'file:///C:/NAV/COD80.TXT',
  'file://server/share%20one/COD80.TXT',
  'untitled:Untitled-1',
  'vscode-vfs://github/a/b/COD80.txt',
])('Q-COR-4: %s is answered under the same address', async (uri) => {
  expect(await show(uri, body('IF b THEN c := 1; ELSE d := 1;'))).toHaveLength(1);
  expect((await ask<{ name: string }[]>('textDocument/documentSymbol', { textDocument: { uri } }))[0].name).toBe(
    'Codeunit 50000 Case',
  );
  await tell('textDocument/didClose', { textDocument: { uri } });
  await settle();
  expect(published.get(uri)!.diagnostics).toEqual([]);
});

test('Q-COR-4: columns count UTF-16 units, also behind letters outside the first plane, and after an edit', async () => {
  const uri = 'file:///emoji.cal';
  const line = "IF b THEN c := '😀é'; ELSE d := 1;";
  const [d] = await show(uri, body(line));
  const at = 6 + line.indexOf(';');
  expect(d.range).toEqual({ start: { line: 6, character: at }, end: { line: 6, character: at + 1 } });
  await tell('textDocument/didChange', {
    textDocument: { uri, version: 2 },
    contentChanges: [{ range: { start: { line: 6, character: at }, end: { line: 6, character: at + 1 } }, text: '' }],
  });
  await settle();
  expect(published.get(uri)).toMatchObject({ version: 2, diagnostics: [] });
});

test('Q-COR-4: a column behind the end of a line means its end', async () => {
  const uri = 'file:///column.cal';
  await show(uri, body('a := 1', 'b := 1;'));
  expect(published.get(uri)!.diagnostics).toHaveLength(1);
  await tell('textDocument/didChange', {
    textDocument: { uri, version: 2 },
    contentChanges: [{ range: { start: { line: 6, character: 99 }, end: { line: 6, character: 99 } }, text: '; // c' }],
  });
  await settle();
  expect(published.get(uri)!.diagnostics).toEqual([]);
});

test('F-EDT-1: //#region folds, nested and with a name; one without its end does not', async () => {
  const uri = 'file:///region.cal';
  await show(
    uri,
    body(
      '//#region Outer',
      'a := 1;',
      '// #region Inner',
      'b := 1;',
      '// #endregion',
      '//#endregion Outer',
      '//#region Open',
      'c := 1;',
    ),
  );
  const folds = await ask<{ startLine: number; endLine: number; kind?: string }[]>('textDocument/foldingRange', {
    textDocument: { uri },
  });
  expect(
    folds
      .filter((f) => f.kind === 'region')
      .map((f) => [f.startLine, f.endLine])
      .sort(),
  ).toEqual([
    [6, 11],
    [8, 10],
  ]);
});

test('Q-PER-1: Replace All, several cursors and changes in any order give the text that the editor shows', async () => {
  const uri = 'file:///many.cal';
  const lines = body(...Array.from({ length: 40 }, (_, i) => `Old := Old + ${i};`)).split('\r\n');
  await show(uri, lines.join('\r\n'));
  const at = (line: number, from: number, to: number, text: string) => ({
    range: { start: { line, character: from }, end: { line, character: to } },
    text,
  });
  const all = lines.flatMap((l, line) => [...l.matchAll(/Old/g)].map((m) => at(line, m.index, m.index + 3, 'Newer')));
  // Backwards as VS Code sends it; then forwards, where each change moves what follows on its line.
  await tell('textDocument/didChange', { textDocument: { uri, version: 2 }, contentChanges: all.reverse() });
  await settle();
  expect(published.get(uri)).toMatchObject({ version: 2, diagnostics: [] });
  await tell('textDocument/didChange', {
    textDocument: { uri, version: 3 },
    contentChanges: [at(6, 6, 11, 'IF a THEN b; ELSE c'), at(7, 6, 11, 'd'), at(7, 6, 7, 'e')],
  });
  await settle();
  const now = published.get(uri)!;
  expect(now.version).toBe(3);
  expect(now.diagnostics.map((d) => [d.code, d.range.start])).toEqual([
    ['semicolon-before-else', { line: 6, character: 17 }],
  ]);
  await tell('textDocument/didChange', { textDocument: { uri, version: 4 }, contentChanges: [at(6, 17, 18, '')] });
  await settle();
  expect(published.get(uri)!.diagnostics).toEqual([]);
});

test('F-WSP-4: the workspace is read in the background with progress, watched, and read again on request', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cal-'));
  const [up, down] = [new PassThrough(), new PassThrough()];
  const watched: { globPattern: string; kind: number }[] = [];
  const progress: { kind: string }[] = [];
  serve(
    createConnection(new StreamMessageReader(up), new StreamMessageWriter(down)),
    resolve('packages/server/src/worker.ts'),
    '',
  );
  const editor = createProtocolConnection(new StreamMessageReader(down), new StreamMessageWriter(up));
  editor.onRequest(
    'client/registerCapability',
    ({ registrations }: { registrations: { method: string; registerOptions: { watchers: typeof watched } }[] }) => {
      for (const r of registrations) {
        if (r.method === 'workspace/didChangeWatchedFiles') {
          watched.push(...r.registerOptions.watchers);
        }
      }
    },
  );
  let made = 0;
  editor.onRequest('window/workDoneProgress/create', async () => {
    made++;
    await new Promise((r) => setTimeout(r, 700));
    return null;
  }); // an editor that is still starting
  editor.onNotification('$/progress', (p: { value: { kind: string } }) => {
    progress.push(p.value);
  });
  editor.listen();
  type State = { index: { state: string; files: number; objects: number } };
  const until = async (objects: number) => {
    for (let i = 0; i < 2400; i++) {
      const { index } = await editor.sendRequest<State>('cal/state', {});
      if (index.state === 'ready' && index.objects === objects) {
        return;
      }
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error(`never ${objects} objects`);
  };
  try {
    mkdirSync(join(dir, 'sub'));
    for (let i = 0; i < 3000; i++) {
      writeFileSync(
        join(dir, i % 2 ? 'sub' : '.', `${i}.txt`),
        body(...Array.from({ length: 300 }, (_, n) => `a := ${n};`)).replace('50000', `${50000 + i}`),
      );
    }
    const uri = pathToFileURL(dir).href;
    await editor.sendRequest('initialize', {
      processId: null,
      rootUri: null,
      capabilities: {
        window: { workDoneProgress: true },
        workspace: { workspaceFolders: true, didChangeWatchedFiles: { dynamicRegistration: true } },
      },
      workspaceFolders: [{ uri, name: 'x' }],
    });
    await editor.sendNotification('initialized', {});
    await until(3000);
    expect(watched.map((w) => w.kind)).toEqual([5, 2]);
    await new Promise((r) => setTimeout(r, 1500));
    expect(made).toBeLessThan(2);
    expect(progress.filter((p) => p.kind === 'begin')).toHaveLength(made);
    expect(progress.filter((p) => p.kind === 'end')).toHaveLength(made);
    // The old side of a comparison counts for nothing.
    await editor.sendNotification('textDocument/didOpen', {
      textDocument: { uri: 'git:/x/a.txt?{}', languageId: 'cal', version: 1, text: body() },
    });
    await until(3000);
    rmSync(join(dir, 'sub'), { recursive: true });
    await editor.sendNotification('workspace/didChangeWatchedFiles', { changes: [{ uri: `${uri}/sub`, type: 3 }] });
    await until(1500);
    writeFileSync(join(dir, 'new.txt'), body());
    await editor.sendRequest('cal/index/start', {});
    await until(1501);
    await editor.sendNotification('workspace/didChangeWorkspaceFolders', {
      event: { added: [], removed: [{ uri, name: 'x' }] },
    });
    for (let i = 0; i < 100 && (await editor.sendRequest<State>('cal/state', {})).index.objects; i++) {
      await new Promise((r) => setTimeout(r, 20));
    }
    expect((await editor.sendRequest<State>('cal/state', {})).index).toMatchObject({
      state: 'none',
      files: 0,
      objects: 0,
    });
  } finally {
    await editor.sendRequest('shutdown');
    editor.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
}, 120_000);
