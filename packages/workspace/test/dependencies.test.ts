import { globSync, readFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { expect, test } from 'vitest';

/** `from '…'` and `import '…'`; in `import(…)` also a template. A comment may well say: from `Document`. */
const IMPORT = /\b(?:(?:from|import)\s*(?=['"])|import\s*\(\s*)(['"`])(?<module>[^'"`\s]+)\1/g;

/** What the sources of a package import from outside of it: other packages, Node, and files that a relative path reaches. */
function importsOf(name: string): string[] {
  const root = resolve('packages', name, 'src') + sep;
  const files = globSync(`packages/${name}/src/**/*.ts`);
  expect(files.length).toBeGreaterThan(0);
  const isOutside = (file: string, module: string) =>
    !module.startsWith('.') || !resolve(dirname(file), module).startsWith(root);
  const imported = files.flatMap((file) =>
    [...readFileSync(file, 'utf8').matchAll(IMPORT)]
      .map(({ groups }) => groups?.module ?? '')
      .filter((module) => isOutside(file, module)),
  );
  return [...new Set(imported)].sort();
}

test('Q-OPS-4: the core imports only its own files and the catalog', () => {
  // That it uses nothing of Node without an import, `typecheck` shows: packages/core/tsconfig.json knows no types of Node.
  expect(importsOf('core').filter((module) => !/^(?:\.\.\/)+catalog\/[\w-]+\.json$/.test(module))).toEqual([]);
});

test('ADR 0006: what belongs to the language knows nothing of the rules, which only a project asks for', () => {
  const files = globSync('packages/core/src/features/checks/**/*.ts');
  expect(files.length).toBeGreaterThan(0);
  for (const file of files) {
    expect(readFileSync(file, 'utf8'), file).not.toMatch(/from '\.\.\/(?:rules|reported|baseline)\//);
  }
});

test('ADR 0006: the workspace needs only the core and Node, so that a program without an editor can use it', () => {
  expect(importsOf('workspace').filter((module) => !module.startsWith('node:'))).toEqual(['@cal/core']);
});

test('ADR 0006: cal-check knows neither the editor nor its server', () => {
  expect(importsOf('check').filter((module) => !module.startsWith('node:'))).toEqual([
    '../package.json',
    '@cal/core',
    '@cal/workspace',
  ]);
});
