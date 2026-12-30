// Searches every thing that is called unused as text, in all files (specs/006: G10). Each place where its name stands all the same has to be explained.
import { resolve } from 'node:path';
import { type Unused, foldCase } from '@cal/core';
import { Index, type PlacedThing, checkFiles, readSource } from '../src/index.ts';

const WORKER = resolve('packages/workspace/src/reading/worker.ts');
const CHECKER = resolve('packages/workspace/src/checking/checker.ts');
const READING_MS = 60_000;
const NAME = /"[^"\r\n]*"|[\p{L}\p{N}_]+/gu;
/** Places shown of each thing. */
const SHOWN = 3;

interface Place {
  file: string;
  line: number;
  row: string;
}

/** Where each name stands, in small letters and without quotes. */
function placesOfNames(files: Iterable<string>, wanted: ReadonlySet<string>): Map<string, Place[]> {
  const places = new Map<string, Place[]>();
  for (const file of files) {
    const rows = readSource(file, undefined).text.split(/\r\n|\n|\r/);
    rows.forEach((row, line) => {
      for (const [written] of row.matchAll(NAME)) {
        const name = foldCase(written.replace(/^"|"$/g, ''));
        if (wanted.has(name)) {
          places.set(name, [...(places.get(name) ?? []), { file, line, row: row.trim() }]);
        }
      }
    });
  }
  return places;
}

const describe = ({ kind, name, object, state, kept }: Unused<PlacedThing>) =>
  `${state} ${kind} ${object.type} ${object.id}${kind === 'object' ? '' : ` ${name}`}${kept ? ` (${kept})` : ''}`;

const folders = process.argv.slice(2).map((folder) => resolve(folder));
const index = new Index(WORKER);
await index.start(folders);
if (!(await index.ready(READING_MS))) {
  throw new Error('the files were not read in time');
}
const { failed, unused } = await checkFiles(
  index,
  CHECKER,
  { uses: true },
  { stopped: () => false, progress: () => {} },
);
if (!unused) {
  throw new Error(`these files could not be read: ${[...failed].map((entry) => entry.join(': ')).join('\n')}`);
}
const paths = [...index.paths()];
index.stop();

const places = placesOfNames(paths, new Set(unused.map(({ name }) => foldCase(name))));
const counts = Object.entries(
  Object.groupBy(unused, ({ kind, state, kept }) => [state, kind, kept].filter(Boolean).join(' ')),
);
let standing = 0;
for (const thing of unused) {
  if (thing.kept || thing.state === 'named only') {
    continue;
  }
  const others = (places.get(foldCase(thing.name)) ?? []).filter(
    ({ file, line }) => file !== thing.file || line !== thing.line,
  );
  if (others.length) {
    standing++;
    console.log(`${describe(thing)}: ${others.length}`);
    for (const { file, line, row } of others.slice(0, SHOWN)) {
      console.log(`    ${file}:${line + 1}: ${row.slice(0, 140)}`);
    }
  }
}
console.log(
  JSON.stringify({
    files: paths.length,
    standing,
    ...Object.fromEntries(counts.map(([key, things]) => [key, things?.length])),
  }),
);
