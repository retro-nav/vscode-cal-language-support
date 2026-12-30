// A file that ends the thread that reads it takes no other file with it.
import { resolve } from 'node:path';
import { expect, test } from 'vitest';
import type { FileJob } from '../src/jobs/thread-jobs.ts';
import { workOnFiles } from '../src/jobs/file-work.ts';

const FRAGILE = resolve('packages/workspace/test/fragile-worker.ts');

async function workOn(files: string[]) {
  const { found, failed } = await workOnFiles<FileJob, string>({
    program: FRAGILE,
    files: { paths: () => files, size: () => 1, codePage: undefined },
    objects: { object: () => undefined, named: () => undefined },
    wanted: { open: new Map() },
    order: {},
    control: { stopped: () => false, progress: () => {} },
  });
  return { found: found.map(({ item }) => item).sort(), failed };
}
const filesNamed = (name: string, count: number) => Array.from({ length: count }, (_, i) => `${name}${1000 + i}.cal`);

test.each([1, 3])('F-RUL-5: with %i files that end their thread, all others are read', async (count) => {
  const good = filesNamed('good', 200);
  const bad = filesNamed('bad', count);
  const all = [...good];
  for (const [i, file] of bad.entries()) {
    all.splice(20 + 60 * i, 0, file);
  }
  const { found, failed } = await workOn(all);
  expect(found).toEqual(good);
  expect([...failed.keys()].sort()).toEqual(bad);
  expect(new Set(failed.values())).toEqual(new Set(['the thread that read it has ended']));
});

test('F-RUL-5: when every file ends its thread, the work ends too, and says of each file that it was not read', async () => {
  const bad = filesNamed('bad', 100);
  const { found, failed } = await workOn(bad);
  expect(found).toEqual([]);
  expect([...failed.keys()].sort()).toEqual(bad);
  expect(failed.get(bad[99])).toContain('the thread that read it has ended');
});
