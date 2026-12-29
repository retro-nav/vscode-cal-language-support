// Lenses with numbers of uses (specs/004-checking.md: D11; F-LNS-1, F-LNS-3, RES-031, RES-032).
import { expect, test } from 'vitest';
import type { CodeLens, Location } from 'vscode-languageserver/node';
import { fileNameOf } from '../editor.ts';
import { closeFile, editor, openFile, uriOf } from './uses-editor.ts';
import { FILES } from './uses-fixtures.ts';

const lensesOf = (name: string) =>
  editor.sendRequest<CodeLens[]>('textDocument/codeLens', { textDocument: { uri: uriOf(name) } });
const resolve = (lens: CodeLens) => editor.sendRequest<CodeLens>('codeLens/resolve', lens);

test('D11, F-LNS-1, F-LNS-3: each number is the length of the list behind it', async () => {
  let compared = 0;
  for (const name of Object.keys(FILES)) {
    await openFile(name);
    const lenses = (await lensesOf(name)).filter(({ data }) => data);
    for (const lens of await Promise.all(lenses.map(resolve))) {
      const title = lens.command?.title ?? '';
      const uses = await editor.sendRequest<Location[]>('textDocument/references', {
        textDocument: { uri: uriOf(name) },
        position: lens.range.start,
        context: { includeDeclaration: false },
      });
      const files = new Set(uses.map(({ uri }) => fileNameOf(uri))).size;
      const [, inFiles, count] = /^(used in )?(\d+)/.exec(title) ?? [];
      const listed = inFiles ? files : uses.length;
      expect(Number(count ?? 0), `${name} ${lens.range.start.line}: ${title}`).toBe(listed);
      compared++;
    }
    await closeFile(name);
  }
  expect(compared).toBeGreaterThan(20);
});

test('F-LNS-3: a table says which pages show it', async () => {
  await openFile('jetty.txt');
  const titles = (await lensesOf('jetty.txt')).map(({ command }) => command?.title);
  expect(titles).toContain('bound by 2 pages');
  await closeFile('jetty.txt');
});

test('RES-032: what nothing names is not called unused', async () => {
  await openFile('code.txt');
  const [object] = await lensesOf('code.txt');
  expect((await resolve(object)).command).toMatchObject({
    title: 'not named in this workspace (menus, web services and job queues are not seen)',
    command: '',
  });
  await closeFile('code.txt');
});
