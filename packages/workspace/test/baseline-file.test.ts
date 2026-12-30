// The baseline is replaced as a whole, or stays as it was.
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { BASELINE_FILE, Baseline } from '@cal/core';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { readProject, writeBaseline } from '../src/index.ts';
import { makeTemporaryFolder, removeFolder } from './folder.ts';

const finding = (text: string) => ({ object: 'Codeunit 50000', place: 'Run', code: 'useless-silencing', text });
const accepting = (text: string) => new Baseline().extended([finding(text)]);

let folder: string;
let path: string;
beforeEach(() => {
  folder = makeTemporaryFolder();
  path = join(folder, BASELINE_FILE);
});
afterEach(() => removeFolder(folder));

test('F-RUL-4: a baseline that cannot be written completely leaves the old one alone', () => {
  const old = accepting('old').toText();
  writeFileSync(path, old);
  mkdirSync(`${path}.new`); // as if the disk were full: the new text finds no place
  expect(() => writeBaseline(readProject(folder), accepting('new'))).toThrow('cannot be written');
  expect(readFileSync(path, 'utf8')).toBe(old);
});

test('F-RUL-4: a baseline is written, and nothing else stays in the folder', () => {
  writeBaseline(readProject(folder), accepting('first'));
  expect(readFileSync(path, 'utf8')).toBe(accepting('first').toText());
  writeBaseline(readProject(folder), accepting('second'));
  expect(readFileSync(path, 'utf8')).toBe(accepting('second').toText());
  expect(readdirSync(folder)).toEqual([BASELINE_FILE]);
});

test.skipIf(process.platform === 'win32')('F-RUL-4: a baseline behind a link stays there, with its rights', () => {
  const real = join(folder, 'shared.json');
  writeFileSync(real, accepting('old').toText());
  chmodSync(real, 0o664);
  symlinkSync(real, path);
  writeBaseline(readProject(folder), accepting('new'));
  expect(lstatSync(path).isSymbolicLink()).toBe(true);
  expect(readFileSync(real, 'utf8')).toBe(accepting('new').toText());
  expect(statSync(real).mode & 0o777).toBe(0o664);
  expect(existsSync(`${real}.new`)).toBe(false);
});
