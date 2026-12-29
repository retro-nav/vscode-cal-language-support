import { globSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

/** What the sources of a package import from other packages, and from Node. */
function importsOf(name: string): string[] {
  const files = globSync(`packages/${name}/src/**/*.ts`);
  expect(files.length).toBeGreaterThan(0);
  const imported = files.flatMap((file) =>
    [...readFileSync(file, 'utf8').matchAll(/\b(?:from|import)\s*\(?\s*'([^'.][^']*)'/g)].map(([, module]) => module),
  );
  return [...new Set(imported)].sort();
}

test('Q-OPS-4: the core needs neither VS Code, nor its protocol, nor Node', () => {
  expect(importsOf('core')).toEqual([]);
});

test('ADR 0006: the workspace needs only the core and Node, so that a program without an editor can use it', () => {
  expect(importsOf('workspace').filter((module) => !module.startsWith('node:'))).toEqual(['@cal/core']);
});
