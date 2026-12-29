// The server through its protocol: what an editor sends, and what it gets back.
import { DELETED_OBJECT } from '../src/session/deleted-objects.ts';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { afterAll, expect, test } from 'vitest';
import type { FoldingRange, PublishDiagnosticsParams } from 'vscode-languageserver/node';
import { isOnAtFirst, problems, reportedProblems } from '@cal/core';
import { connectEditor, initialize, makeTemporaryFolder, openDocument } from './editor.ts';

const editor = connectEditor('');
const published = new Map<string, PublishDiagnosticsParams>();
editor.onNotification('textDocument/publishDiagnostics', (params: PublishDiagnosticsParams) => {
  published.set(params.uri, params);
});
editor.listen();
afterAll(() => editor.dispose());

const ask = <Answer>(method: string, params: unknown) => editor.sendRequest<Answer>(method, params);
const tell = (method: string, params: unknown) => editor.sendNotification(method, params as object);
/** Messages are answered in order: after this answer, everything sent before it has been worked on. */
const waitUntilAnswered = () => ask('cal/state', {});
const initialized = ask('initialize', {
  processId: null,
  rootUri: null,
  capabilities: {},
  initializationOptions: { problemsOff: ['unclosed-text'] },
}).then(() => tell('initialized', {}));
/** Opens a document, and gives back its problems. */
async function problemsOf(uri: string, text: string) {
  await initialized;
  await openDocument(editor, uri, text);
  await waitUntilAnswered();
  return published.get(uri)!.diagnostics;
}
/** A codeunit with these lines in its function; they begin on line 6, in column 6. */
const codeunitWith = (...lines: string[]) =>
  [
    'OBJECT Codeunit 50000 Case',
    '{',
    '  CODE',
    '  {',
    '    PROCEDURE Run@1(a@1000 : Text;b@1001 : Boolean;c@1002 : Text;d@1003 : Text);',
    '    BEGIN',
    ...lines.map((line) => `      ${line}`),
    '    END;',
    '',
    '    BEGIN',
    '    END.',
    '  }',
    '}',
    '',
  ].join('\r\n');
const switchOff = async (off: string[]) => {
  await tell('workspace/didChangeConfiguration', { settings: { cal: { problems: { off } } } });
  await waitUntilAnswered();
};

test('F-DIA-6: a problem that is switched off is not shown, from the start and after a change of the setting', async () => {
  const uri = 'file:///off.cal';
  const text = codeunitWith("a := 'x", 'IF b THEN c := 1; ELSE d := 1;');
  const codes = () => published.get(uri)!.diagnostics.map(({ code }) => code);
  await problemsOf(uri, text);
  expect(codes()).toEqual(['semicolon-before-else']);
  await switchOff([]);
  expect(codes()).toEqual(['unclosed-text', 'semicolon-before-else']);
  await switchOff(['unclosed-text', 'semicolon-before-else']);
  expect(codes()).toEqual([]);
  await switchOff([]);
});

test('F-DIA-6: the link of every problem leads to a chapter that has its rule, and the setting offers every problem', async () => {
  const [problem] = await problemsOf('file:///link.cal', codeunitWith('IF b THEN c := 1; ELSE d := 1;'));
  const link = problem.codeDescription!.href;
  const root = 'https://github.com/retro-nav/vscode-cal-language-support/blob/main/';
  expect(link.startsWith(root)).toBe(true);
  expect(readFileSync(link.slice(root.length), 'utf8')).toContain(`**${problems['semicolon-before-else'].rule}**`);
  const known = { ...problems, ...reportedProblems };
  const chapters = readFileSync('packages/server/src/handlers/problems.ts', 'utf8');
  for (const [code, { rule }] of Object.entries(known)) {
    const file = new RegExp(`${rule.slice(0, 3)}: '([^']+)'`).exec(chapters)?.[1];
    expect(readFileSync(`docs/language/${file}.md`, 'utf8'), code).toContain(`**${rule}**`);
  }
  const settings = JSON.parse(readFileSync('packages/client/package.json', 'utf8')).contributes.configuration
    .properties;
  const offered = (setting: string) => settings[setting].items.enum.toSorted();
  expect(offered('cal.problems.off')).toEqual([...Object.keys(known), DELETED_OBJECT].sort());
  expect(offered('cal.problems.on')).toEqual(
    Object.keys(known)
      .filter((code) => !isOnAtFirst(code))
      .sort(),
  );
});

test.each([
  'file:///c%3A/NAV%20Objects/Gr%C3%B6%C3%9Fe%2C%20100%25.txt',
  'file:///C:/NAV/COD80.TXT',
  'file://server/share%20one/COD80.TXT',
  'untitled:Untitled-1',
  'vscode-vfs://github/a/b/COD80.txt',
])('Q-COR-4: %s is answered under the same address', async (uri) => {
  expect(await problemsOf(uri, codeunitWith('IF b THEN c := 1; ELSE d := 1;'))).toHaveLength(1);
  expect((await ask<{ name: string }[]>('textDocument/documentSymbol', { textDocument: { uri } }))[0].name).toBe(
    'Codeunit 50000 Case',
  );
  await tell('textDocument/didClose', { textDocument: { uri } });
  await waitUntilAnswered();
  expect(published.get(uri)!.diagnostics).toEqual([]);
});

test('Q-COR-4: columns count UTF-16 units, also behind letters outside the first plane, and after an edit', async () => {
  const uri = 'file:///emoji.cal';
  const line = "IF b THEN c := '😀é'; ELSE d := 1;";
  const [problem] = await problemsOf(uri, codeunitWith(line));
  const semicolon = 6 + line.indexOf(';');
  expect(problem.range).toEqual({
    start: { line: 6, character: semicolon },
    end: { line: 6, character: semicolon + 1 },
  });
  await tell('textDocument/didChange', {
    textDocument: { uri, version: 2 },
    contentChanges: [
      { range: { start: { line: 6, character: semicolon }, end: { line: 6, character: semicolon + 1 } }, text: '' },
    ],
  });
  await waitUntilAnswered();
  expect(published.get(uri)).toMatchObject({ version: 2, diagnostics: [] });
});

test('Q-COR-4: a column behind the end of a line means its end', async () => {
  const uri = 'file:///column.cal';
  await problemsOf(uri, codeunitWith('a := 1', 'b := 1;'));
  expect(published.get(uri)!.diagnostics).toHaveLength(1);
  await tell('textDocument/didChange', {
    textDocument: { uri, version: 2 },
    contentChanges: [{ range: { start: { line: 6, character: 99 }, end: { line: 6, character: 99 } }, text: '; // c' }],
  });
  await waitUntilAnswered();
  expect(published.get(uri)!.diagnostics).toEqual([]);
});

test('F-EDT-1: //#region folds, nested and with a name; one without its end does not', async () => {
  const uri = 'file:///region.cal';
  await problemsOf(
    uri,
    codeunitWith(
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
  const folds = await ask<FoldingRange[]>('textDocument/foldingRange', {
    textDocument: { uri },
  });
  expect(
    folds
      .filter(({ kind }) => kind === 'region')
      .map(({ startLine, endLine }) => [startLine, endLine])
      .sort(),
  ).toEqual([
    [6, 11],
    [8, 10],
  ]);
});

test('Q-PER-1: Replace All, several cursors and changes in any order give the text that the editor shows', async () => {
  const uri = 'file:///many.cal';
  const lines = codeunitWith(...Array.from({ length: 40 }, (_, i) => `Old := Old + ${i};`)).split('\r\n');
  await problemsOf(uri, lines.join('\r\n'));
  const change = (line: number, from: number, to: number, text: string) => ({
    range: { start: { line, character: from }, end: { line, character: to } },
    text,
  });
  const replaceAll = lines.flatMap((lineText, line) =>
    [...lineText.matchAll(/Old/g)].map(({ index }) => change(line, index, index + 3, 'Newer')),
  );
  // Backwards as VS Code sends it; then forwards, where each change moves what follows on its line.
  await tell('textDocument/didChange', { textDocument: { uri, version: 2 }, contentChanges: replaceAll.reverse() });
  await waitUntilAnswered();
  expect(published.get(uri)).toMatchObject({ version: 2, diagnostics: [] });
  await tell('textDocument/didChange', {
    textDocument: { uri, version: 3 },
    contentChanges: [change(6, 6, 11, 'IF a THEN b; ELSE c'), change(7, 6, 11, 'd'), change(7, 6, 7, 'e')],
  });
  await waitUntilAnswered();
  const afterEdits = published.get(uri)!;
  expect(afterEdits.version).toBe(3);
  expect(afterEdits.diagnostics.map(({ code, range }) => [code, range.start])).toEqual([
    ['semicolon-before-else', { line: 6, character: 17 }],
  ]);
  await tell('textDocument/didChange', { textDocument: { uri, version: 4 }, contentChanges: [change(6, 17, 18, '')] });
  await waitUntilAnswered();
  expect(published.get(uri)!.diagnostics).toEqual([]);
});

test('F-WSP-4: the workspace is read in the background with progress, watched, and read again on request', async () => {
  const folder = makeTemporaryFolder();
  const watched: { globPattern: string; kind: number }[] = [];
  const progress: { kind: string }[] = [];
  const editor = connectEditor('');
  editor.onRequest(
    'client/registerCapability',
    ({ registrations }: { registrations: { method: string; registerOptions: { watchers: typeof watched } }[] }) => {
      for (const { method, registerOptions } of registrations) {
        if (method === 'workspace/didChangeWatchedFiles') {
          watched.push(...registerOptions.watchers);
        }
      }
    },
  );
  let progressBars = 0;
  editor.onRequest('window/workDoneProgress/create', async () => {
    progressBars++;
    await delay(700);
    return null;
  }); // an editor that is still starting
  editor.onNotification('$/progress', ({ value }: { value: { kind: string } }) => {
    progress.push(value);
  });
  editor.listen();
  type State = { index: { state: string; files: number; objects: number } };
  const indexState = async () => (await editor.sendRequest<State>('cal/state', {})).index;
  const waitForObjects = async (objects: number) => {
    for (let i = 0; i < 2400; i++) {
      const index = await indexState();
      if (index.state === 'ready' && index.objects === objects) {
        return;
      }
      await delay(25);
    }
    throw new Error(`never ${objects} objects`);
  };
  try {
    mkdirSync(join(folder, 'sub'));
    const statements = Array.from({ length: 300 }, (_, i) => `a := ${i};`);
    for (let i = 0; i < 3000; i++) {
      writeFileSync(
        join(folder, i % 2 ? 'sub' : '.', `${i}.txt`),
        codeunitWith(...statements).replace('50000', `${50000 + i}`),
      );
    }
    const uri = pathToFileURL(folder).href;
    await initialize(editor, [folder], {
      window: { workDoneProgress: true },
      workspace: { workspaceFolders: true, didChangeWatchedFiles: { dynamicRegistration: true } },
    });
    await editor.sendNotification('initialized', {});
    await waitForObjects(3000);
    expect(watched.map(({ kind }) => kind)).toEqual([5, 2]);
    await delay(1500);
    expect(progressBars).toBeLessThan(2);
    expect(progress.filter(({ kind }) => kind === 'begin')).toHaveLength(progressBars);
    expect(progress.filter(({ kind }) => kind === 'end')).toHaveLength(progressBars);
    // The old side of a comparison counts for nothing.
    await openDocument(editor, 'git:/x/a.txt?{}', codeunitWith());
    await waitForObjects(3000);
    rmSync(join(folder, 'sub'), { recursive: true });
    await editor.sendNotification('workspace/didChangeWatchedFiles', { changes: [{ uri: `${uri}/sub`, type: 3 }] });
    await waitForObjects(1500);
    writeFileSync(join(folder, 'new.txt'), codeunitWith());
    await editor.sendRequest('cal/index/start', {});
    await waitForObjects(1501);
    await editor.sendNotification('workspace/didChangeWorkspaceFolders', {
      event: { added: [], removed: [{ uri, name: 'x' }] },
    });
    for (let i = 0; i < 100 && (await indexState()).objects; i++) {
      await delay(20);
    }
    expect(await indexState()).toMatchObject({
      state: 'none',
      files: 0,
      objects: 0,
    });
  } finally {
    await editor.sendRequest('shutdown');
    editor.dispose();
    rmSync(folder, { recursive: true, force: true });
  }
}, 120_000);
