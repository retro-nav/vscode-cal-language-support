import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { bundledPackages, noticesOf } from '../../../tools/build/third-party.ts';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'third-party-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function packageWith(license: string, files: Record<string, string>): string {
  const folder = join(root, 'boat');
  mkdirSync(folder);
  writeFileSync(join(folder, 'package.json'), JSON.stringify({ name: 'boat', version: '1.2.3', license }));
  for (const [file, text] of Object.entries(files)) {
    writeFileSync(join(folder, file), text);
  }
  return folder;
}

const bundleOf = (inputs: Record<string, number>) => ({
  outputs: {
    'out.js': {
      bytes: 1,
      imports: [],
      exports: [],
      inputs: Object.fromEntries(Object.entries(inputs).map(([file, bytesInOutput]) => [file, { bytesInOutput }])),
    },
  },
});

test('ADR 0005: only packages whose code is in a bundle are named, each once, also scoped and nested ones', () => {
  const bundles = [
    bundleOf({ 'packages/core/src/index.ts': 5, 'node_modules/yaml/a.js': 5, 'node_modules/unused/a.js': 0 }),
    bundleOf({
      'node_modules/yaml/b.js': 5,
      'node_modules/@sea/boat/a.js': 5,
      'node_modules/yaml/node_modules/x/a.js': 5,
    }),
  ];
  expect(bundledPackages(bundles)).toEqual([
    'node_modules/@sea/boat',
    'node_modules/yaml',
    'node_modules/yaml/node_modules/x',
  ]);
});

test('ADR 0005: licence and notices of a package go along with it', () => {
  const folder = packageWith('MIT', { 'License.txt': 'Copyright Harbour\r\n', 'thirdpartynotices.txt': 'And Pier' });
  expect(noticesOf([folder])).toContain('boat 1.2.3 (MIT)\n\nCopyright Harbour\n\nAnd Pier\n');
});

test('ADR 0005: a licence that is not accepted, or has no text, stops the build', () => {
  const folder = packageWith('SSPL-1.0', { LICENSE: 'text' });
  expect(() => noticesOf([folder])).toThrow('boat has the licence SSPL-1.0');
  rmSync(folder, { recursive: true });
  expect(() => noticesOf([packageWith('MIT', {})])).toThrow('boat has no licence text');
});
