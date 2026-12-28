import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, extname, join } from 'node:path';

const PRODUCT = '.cache/nav2018-product';
const OBJECTS = join(PRODUCT, 'database/objects');
/** Microsoft published this part itself, under the MIT licence. */
const PUBLIC = 'corpus/cal-open-library';
const NOT_OURS = new Set(['.git', '.cache', 'corpus', 'samples', 'node_modules', 'dist', 'out', 'catalog', 'LICENSE']);
/** So many equal lines in a row count as copied. */
const RUN_LENGTH = 3;
const SHORTEST_LINE = 8;
/** Lines that stand in every export. */
const COMMON_LINE = /^(\/\/|OBJECT-PROPERTIES|PROPERTIES|CONTROLS|FIELDGROUPS|OnRun=BEGIN)/;

const filesIn = (folder: string, skipped = new Set<string>()): string[] =>
  readdirSync(folder, { withFileTypes: true })
    .filter((entry) => !skipped.has(entry.name))
    .flatMap((entry) => {
      const path = join(folder, entry.name);
      return entry.isDirectory() ? filesIn(path, skipped) : [path];
    });

/** Every run of lines in a file, without regard to blanks, empty lines and lines that say nothing. */
function runsIn(path: string): { line: number; text: string }[] {
  const lines = readFileSync(path, 'latin1')
    .split(/\r\n|\n|\r/)
    .map((written, i) => ({ text: written.replace(/\s+/g, ' ').trim(), line: i + 1 }))
    .filter(({ text }) => text.length >= SHORTEST_LINE && !COMMON_LINE.test(text));
  return lines.slice(0, Math.max(0, lines.length - RUN_LENGTH + 1)).map(({ line }, i) => ({
    line,
    text: lines
      .slice(i, i + RUN_LENGTH)
      .map(({ text }) => text)
      .join('\n'),
  }));
}

/** Where each run of our own files stands. */
function ownRuns(): Map<string, string> {
  const own = new Map<string, string>();
  for (const file of filesIn('.', NOT_OURS).filter((path) => /^\.(txt|cal|md|json|ts)$/i.test(extname(path)))) {
    for (const { line, text } of runsIn(file)) {
      own.set(text, `${file}:${line}`);
    }
  }
  for (const file of existsSync(PUBLIC) ? filesIn(PUBLIC) : []) {
    for (const { text } of runsIn(file)) {
      own.delete(text);
    }
  }
  return own;
}

/** Finds C/AL that was copied from NAV or CRONUS. */
export function findCopies(): string[] {
  if (!existsSync(OBJECTS)) {
    console.log('SKIPPED: copied code, because the NAV data is not here (tools/product/README.md)');
    return [];
  }
  const own = ownRuns();
  const product = [...filesIn(OBJECTS).filter((file) => file.endsWith('.code')), ...filesIn(join(PRODUCT, 'exports'))];
  const problems = product.flatMap((file) =>
    runsIn(file).flatMap(({ line, text }) => {
      const place = own.get(text);
      return place ? [`${place}: ${RUN_LENGTH} lines equal to ${basename(file)}:${line}; must not be published`] : [];
    }),
  );
  console.log(`compared with ${product.length} NAV and CRONUS files`);
  return problems;
}
