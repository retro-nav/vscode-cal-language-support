// Which files belong to a project, and what is said about patterns that find none (specs/005: E3a).
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { type FileChoice, Index, ProjectFiles, everyFile } from '../src/index.ts';
import { makeTemporaryFolder, removeFolder } from './folder.ts';
import { WORKER } from './programs.ts';

const OBJECT = 'OBJECT Codeunit 50000 Case\r\n{\r\n  CODE\r\n  {\r\n    BEGIN\r\n    END.\r\n  }\r\n}\r\n';
let folder = '';
beforeEach(() => {
  folder = makeTemporaryFolder();
  for (const name of ['Objects', 'Old', 'Other']) {
    mkdirSync(join(folder, name));
    writeFileSync(join(folder, name, 'a.cal'), OBJECT);
  }
});
afterEach(() => removeFolder(folder));

const filesOf = (patterns: string[], folders = [folder]) =>
  new ProjectFiles(join(folder, 'cal-rules.json'), patterns, folders);
async function read(index: Index, choice: FileChoice, folders = [folder]): Promise<string[]> {
  await index.start(folders, undefined, false, choice);
  expect(await index.ready(20_000)).toBe(true);
  return index
    .paths()
    .map((file) => file.slice(folder.length + 1).replaceAll('\\', '/'))
    .sort();
}

test('F-RUL-2: only what the patterns name is read, and folders that none of them reaches are not looked through', async () => {
  const index = new Index(WORKER);
  expect(await read(index, filesOf(['Objects']))).toEqual(['Objects/a.cal']);
  expect(await read(index, everyFile)).toEqual(['Objects/a.cal', 'Old/a.cal', 'Other/a.cal']);
  expect(await read(index, filesOf(['Objects', 'Old/*.txt']))).toEqual(['Objects/a.cal']);
  expect(filesOf(['Objects']).mayHold(join(folder, 'Old'))).toBe(false);
  index.stop();
});

test('F-RUL-2, F-WSP-5: files from the cache count only if the project names them', async () => {
  const cache = join(folder, 'cache.bin');
  const first = new Index(WORKER, () => {}, cache);
  await read(first, everyFile);
  await expect.poll(() => existsSync(cache), { timeout: 20_000 }).toBe(true);
  first.stop();
  const second = new Index(WORKER, () => {}, cache);
  expect(await read(second, filesOf(['Old']))).toEqual(['Old/a.cal']);
  second.stop();
});

test('F-RUL-2: another folder of the workspace is read whole, also inside of the project', async () => {
  const folders = [folder, join(folder, 'Other')];
  const index = new Index(WORKER);
  expect(await read(index, filesOf(['Objects'], folders), folders)).toEqual(['Objects/a.cal', 'Other/a.cal']);
  index.stop();
});

test('SEM-100, E3a: a pattern finds nothing only if nothing unreadable may be meant', () => {
  const files = filesOf(['Objects', 'Object', 'Old/*.cal']);
  const [objects, old] = [join(folder, 'Objects', 'a.cal'), join(folder, 'Old')];
  expect(files.areIdle([objects], [])).toEqual([false, true, true]);
  expect(files.areIdle([], [objects, old])).toEqual([false, true, false]);
  expect(files.areIdle([], [folder])).toEqual([false, false, false]);
});

test('Q-PER-4: 10,000 files and 40 patterns delay no key', () => {
  const paths = Array.from({ length: 10_000 }, (_, i) => join(folder, `Module${i % 100}`, 'Objects', `COD${i}.cal`));
  const files = filesOf(Array.from({ length: 40 }, (_, i) => `Modul${i}/**/*.cal`));
  files.areIdle(paths, []);
  const start = performance.now();
  expect(files.areIdle(paths, [])).not.toContain(false);
  expect(performance.now() - start).toBeLessThan(400);
});
