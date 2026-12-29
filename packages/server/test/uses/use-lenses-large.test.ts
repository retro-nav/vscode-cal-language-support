// Lenses in a workspace too large to count unasked (specs/004-checking.md: D11; F-LNS-1, Q-PER-4).
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { CodeLens, Location } from 'vscode-languageserver/node';
import { connectEditor, initialize, makeTemporaryFolder, openDocument, waitUntilRead } from '../editor.ts';
import { TABLE_WITH_GO, callerOfGo } from './uses-fixtures.ts';

const BLANK_LINES = '\r\n'.repeat(26_000_000);
const folder = makeTemporaryFolder();
const uri = pathToFileURL(join(folder, 'table.txt')).href;
const editor = connectEditor();
editor.listen();

beforeAll(async () => {
  writeFileSync(join(folder, 'table.txt'), TABLE_WITH_GO);
  writeFileSync(join(folder, 'large.txt'), callerOfGo(50001, '      T.Go;\r\n') + BLANK_LINES);
  await initialize(editor, [folder]);
  await editor.sendNotification('initialized', {});
  await waitUntilRead(editor);
});
afterAll(() => {
  editor.dispose();
  rmSync(folder, { recursive: true, force: true });
});

test('F-LNS-1, Q-PER-4: above 50 MB nothing is counted unasked, and what a click needs is there', async () => {
  await openDocument(editor, uri, TABLE_WITH_GO);
  const lenses = await editor.sendRequest<CodeLens[]>('textDocument/codeLens', { textDocument: { uri } });
  const uncounted = lenses.filter(({ data }) => data);
  expect(uncounted.length).toBeGreaterThan(0);
  for (const lens of uncounted) {
    const { command } = await editor.sendRequest<CodeLens>('codeLens/resolve', lens);
    expect(command).toMatchObject({ title: 'show uses', command: 'cal.showUses' });
    expect(command?.arguments).toEqual([uri, lens.range.start, expect.stringMatching(/^not named in this workspace/)]);
    const uses = await editor.sendRequest<Location[]>('textDocument/references', {
      textDocument: { uri },
      position: lens.range.start,
      context: { includeDeclaration: false },
    });
    expect(uses.length).toBeGreaterThan(0);
  }
});
