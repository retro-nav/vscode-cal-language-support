import { globSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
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

test('Q-OPS-4: the core imports only its own files, the catalog, and the reader of YAML', () => {
  // That it uses nothing of Node without an import, `typecheck` shows: packages/core/tsconfig.json knows no types of Node.
  expect(importsOf('core').filter((module) => !/^(?:\.\.\/)+catalog\/[\w-]+\.json$/.test(module))).toEqual(['yaml']);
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

/** ADR 0001: each folder uses only the ones before it. */
const LAYERS = ['text', 'syntax', 'parser', 'document', 'declarations', 'files', 'platform', 'meaning', 'features'];

test('ADR 0001: no folder of the core uses one below it', () => {
  const core = resolve('packages/core/src') + sep;
  const layerOf = (file: string) => LAYERS.indexOf(file.slice(core.length).split(sep)[0]);
  const wrong: string[] = [];
  for (const [file, imported] of filesOf('core')) {
    if (file === `${core}index.ts`) {
      continue;
    }
    expect(layerOf(file), file).toBeGreaterThanOrEqual(0);
    const below = imported.filter((other) => layerOf(other) > layerOf(file));
    wrong.push(...below.map((other) => `${file} uses ${other}`));
  }
  expect(wrong).toEqual([]);
});

test.each(['core', 'workspace', 'server', 'client'])(
  'ADR 0001: no files of %s need each other in a circle, types included',
  (name) => {
    const files = filesOf(name);
    const done = new Set<string>();
    const circles: string[] = [];
    const follow = (file: string, path: string[]) => {
      if (path.includes(file)) {
        circles.push(
          [...path.slice(path.indexOf(file)), file].map((step) => relative(process.cwd(), step)).join(' > '),
        );
      } else if (!done.has(file)) {
        for (const other of files.get(file) ?? []) {
          follow(other, [...path, file]);
        }
        done.add(file);
      }
    };
    for (const file of files.keys()) {
      follow(file, []);
    }
    expect(circles).toEqual([]);
  },
);

/** The sources of a package, and which of them each one imports. */
function filesOf(name: string): Map<string, string[]> {
  const files = globSync(`packages/${name}/src/**/*.ts`).map((file) => resolve(file));
  expect(files.length).toBeGreaterThan(0);
  const known = new Set(files);
  const importedBy = (file: string) =>
    [...readFileSync(file, 'utf8').matchAll(IMPORT)]
      .map(({ groups }) => resolve(dirname(file), groups?.module ?? ''))
      .filter((other) => known.has(other));
  return new Map(files.map((file) => [file, importedBy(file)]));
}
