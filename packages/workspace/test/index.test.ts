// The index on a real folder, with real threads (F-WSP-4, F-WSP-8).
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { afterEach, expect, test, vi } from 'vitest';
import { CalDocument, declarations, unpack } from '@cal/core';
import { loadCache, saveCache } from '../src/index/cache.ts';
import { LARGE_FILE_BYTES } from '../src/files/disk.ts';
import { fileOf } from '../src/files/paths.ts';
import { Index } from '../src/index/workspace-index.ts';
import { makeTemporaryFolder, removeFolder } from './folder.ts';
import { WORKER } from './programs.ts';

/** A test can hold back the loading of the cache, which takes a second or two in a large workspace. */
const gate = vi.hoisted(() => ({ open: Promise.resolve() }));
vi.mock('../src/index/cache.ts', async (original) => {
  const real = await original<typeof import('../src/index/cache.ts')>();
  return {
    ...real,
    loadCache: async (...given: Parameters<typeof real.loadCache>) => {
      await gate.open;
      return real.loadCache(...given);
    },
  };
});

const indexes: { index: Index; folder: string }[] = [];
afterEach(() => {
  for (const { index, folder } of indexes.splice(0)) {
    index.stop();
    removeFolder(folder);
  }
});
const tableText = (id: number, name: string, ...fields: string[]) =>
  `OBJECT Table ${id} ${name}\r\n{\r\n  FIELDS\r\n  {\r\n${fields.map((field, i) => `    { ${i + 1}   ;   ;${field} ;Code20 }\r\n`).join('')}  }\r\n}\r\n`;
const namesIn = (index: Index) => [...index.all()].map(({ object }) => object.name).sort();
/** `count` files, each with one table. */
const manyTables = (count: number, nameOf: (i: number) => string) =>
  Object.fromEntries(Array.from({ length: count }, (_, i) => [`${i}.txt`, tableText(i + 1, nameOf(i))]));

/** A folder with these files, and an index that has not read them yet. */
function makeWorkspace(files: Record<string, string | Uint8Array>, program = WORKER) {
  const folder = makeTemporaryFolder();
  const index = new Index(program);
  const uri = (name: string) => pathToFileURL(join(folder, name)).href;
  indexes.push({ index, folder });
  const write = (name: string, text: string | Uint8Array) => {
    mkdirSync(join(folder, name, '..'), { recursive: true });
    writeFileSync(join(folder, name), text);
  };
  for (const [name, text] of Object.entries(files)) {
    write(name, text);
  }
  return {
    folder,
    index,
    uri,
    write,
    names: () => namesIn(index),
    read: async () => {
      await index.start([folder]);
      await waitUntilReady(index);
    },
  };
}
const waitUntilReady = async (index: Index) => expect(await index.ready(20_000)).toBe(true);

test('F-WSP-4: finds the C/AL in all folders, and leaves everything else alone', async () => {
  const workspace = makeWorkspace({
    'a.txt': tableText(1, 'One'),
    'deep/er/b.CAL': tableText(2, 'Two'),
    'c.Nav': tableText(3, 'Three') + tableText(4, 'Four'),
    'letter.txt': 'Dear OBJECT Table 18',
    'empty.txt': '',
    'code.al': tableText(5, 'Five'),
    '._a.txt': tableText(9, 'Nine'),
    'noted.cal': `// exported by Bob\r\n${tableText(10, 'Noted')}`,
    '.git/x.txt': tableText(6, 'Six'),
    'node_modules/y.txt': tableText(7, 'Seven'),
    'utf16.txt': Buffer.from(`\ufeff${tableText(8, 'Āžuols')}`, 'utf16le'),
  });
  symlinkSync(workspace.folder, join(workspace.folder, 'circle'));
  expect(workspace.index.status.state).toBe('none');
  await workspace.read();
  expect(workspace.names()).toEqual(['Four', 'Noted', 'One', 'Three', 'Two', 'Āžuols']);
  expect(workspace.index.status).toMatchObject({ state: 'ready', objects: 6, failed: 0, waiting: 0 });
  expect(workspace.index.object('table', 4)?.name).toBe('Four');
  expect(workspace.index.named('Table', 'fOUR')?.id).toBe(4);
  expect(workspace.index.object('Page', 4)).toBeUndefined();
});

test('files that are written, created and deleted are followed, and so are whole folders', async () => {
  const workspace = makeWorkspace({
    'a.txt': tableText(1, 'One'),
    'sub/b.txt': tableText(2, 'Two'),
    'sub/c.txt': tableText(3, 'Three'),
  });
  await workspace.read();
  workspace.write('a.txt', tableText(1, 'Uno'));
  workspace.write('d.txt', tableText(4, 'Four'));
  await Promise.all([
    workspace.index.filesChanged([{ uri: workspace.uri('a.txt'), deleted: false }]),
    workspace.index.filesChanged([{ uri: workspace.uri('d.txt'), deleted: false }]),
  ]);
  await waitUntilReady(workspace.index);
  expect(workspace.names()).toEqual(['Four', 'Three', 'Two', 'Uno']);
  expect(workspace.index.named('Table', 'One')).toBeUndefined();
  // A folder that moves is two events, and none for its files.
  renameSync(join(workspace.folder, 'sub'), join(workspace.folder, 'moved'));
  await workspace.index.filesChanged([{ uri: workspace.uri('sub'), deleted: true }]);
  expect(workspace.names()).toEqual(['Four', 'Uno']);
  await workspace.index.filesChanged([{ uri: workspace.uri('moved'), deleted: false }]);
  await waitUntilReady(workspace.index);
  expect(workspace.names()).toEqual(['Four', 'Three', 'Two', 'Uno']);
  // Deleted between the event and the reading.
  rmSync(join(workspace.folder, 'd.txt'));
  await workspace.index.filesChanged([{ uri: workspace.uri('d.txt'), deleted: false }]);
  rmSync(join(workspace.folder, 'a.txt'));
  await workspace.index.filesChanged([{ uri: workspace.uri('a.txt'), deleted: true }]);
  await waitUntilReady(workspace.index);
  expect(workspace.index.status).toMatchObject({ files: 2, objects: 2 });
  await workspace.index.start();
  await waitUntilReady(workspace.index);
  expect(workspace.names()).toEqual(['Three', 'Two']);
});

test('the last of many quick changes counts', async () => {
  const workspace = makeWorkspace({ 'a.txt': tableText(1, 'Zero') });
  await workspace.read();
  const changes: Promise<void>[] = [];
  for (let i = 1; i <= 50; i++) {
    workspace.write('a.txt', tableText(1, `Name ${i}`));
    changes.push(workspace.index.filesChanged([{ uri: workspace.uri('a.txt'), deleted: false }]));
    if (i % 10 === 0) {
      await delay(15);
    }
  }
  await Promise.all(changes);
  await waitUntilReady(workspace.index);
  expect(workspace.names()).toEqual(['Name 50']);
});

test('unsaved text counts, also while files are read, until the document is closed', async () => {
  const workspace = makeWorkspace({ 'a.txt': tableText(1, 'File', 'Old') });
  let text = tableText(1, 'Unsaved', 'New');
  let asked = 0;
  workspace.index.opened(workspace.uri('a.txt'), () => {
    asked++;
    return declarations(new CalDocument(text));
  });
  await workspace.read();
  expect(workspace.index.object('Table', 1)).toMatchObject({ name: 'Unsaved', fields: [{ name: 'New' }] });
  expect(workspace.names()).toEqual(['Unsaved']);
  const before = asked;
  for (let i = 0; i < 100; i++) {
    workspace.index.edited(workspace.uri('a.txt'));
  }
  expect(asked).toBe(before); // typing costs nothing until somebody asks
  text = tableText(1, 'Again');
  workspace.index.edited(workspace.uri('a.txt'));
  expect(workspace.names()).toEqual(['Again']);
  workspace.index.closed(workspace.uri('a.txt'));
  expect(workspace.names()).toEqual(['File']);
  workspace.index.opened('untitled:Untitled-1', () => declarations(new CalDocument(tableText(9, 'Nowhere'))));
  expect(workspace.names()).toEqual(['File', 'Nowhere']);
  workspace.index.closed('untitled:Untitled-1');
  expect(workspace.names()).toEqual(['File']);
});

test('OBJ-080: two files with the same object are both known, the open one first', async () => {
  const workspace = makeWorkspace({ 'b.txt': tableText(1, 'Second'), 'a.txt': tableText(1, 'First') });
  await workspace.read();
  expect(workspace.index.objects('Table', 1).map(({ object }) => object.name)).toEqual(['First', 'Second']);
  workspace.index.opened(workspace.uri('b.txt'), () => declarations(new CalDocument(tableText(1, 'Second'))));
  expect(workspace.index.objects('Table', 1).map(({ object }) => object.name)).toEqual(['Second', 'First']);
  expect(workspace.index.object('Table', 1)?.name).toBe('Second');
});

test('Q-PER-4: reading can be stopped, and started again', async () => {
  const workspace = makeWorkspace(manyTables(600, (i) => `T${i}`));
  const reading = workspace.index.start([workspace.folder]);
  workspace.index.stop();
  await reading;
  expect(workspace.index.status).toMatchObject({ state: 'stopped', waiting: 0 });
  expect(await workspace.index.ready()).toBe(false);
  await workspace.read();
  expect(workspace.index.status).toMatchObject({ state: 'ready', files: 600, objects: 600 });
});

test('Q-PER-5: a question waits for the index only as long as it says', async () => {
  const workspace = makeWorkspace(manyTables(300, (i) => `T${i}`));
  void workspace.index.start([workspace.folder]);
  const started = performance.now();
  expect(await workspace.index.ready(1)).toBe(false);
  expect(performance.now() - started).toBeLessThan(500);
  await waitUntilReady(workspace.index);
});

test('Q-COR-3: a file that ends its thread is given up, and the others are read', async () => {
  const workspace = makeWorkspace({});
  const program = join(workspace.folder, 'program.ts');
  writeFileSync(
    program,
    `import { parentPort } from 'node:worker_threads';\nparentPort.on('message', ({ job }) => { if (!job) return; if (job.files.some(x => x.path.includes('bad'))) process.exit(1); parentPort.postMessage({ done: true, parts: job.files.map(x => ({ ...x, state: 'read', objects: [{ type: 'Table', id: 1, name: x.path.slice(-5, -4), at: 0, table: 1, fields: [], functions: [], columns: [] }] })) }); });\n`,
  );
  const readByProgram = makeWorkspace({ 'a.txt': '', 'b.txt': '', 'bad.txt': '', 'c.txt': '' }, program);
  await readByProgram.read();
  expect(readByProgram.names()).toEqual(['a', 'b', 'c']);
  expect(readByProgram.index.status.failed).toBe(1);
});

test('F-RUL-2, FMT-003: without a code page after there was one, every file is read again and its code page found out', async () => {
  const table = Buffer.from(tableText(1, 'L\x94we'), 'latin1');
  const { folder, index } = makeWorkspace({ 'a.txt': table });
  await index.start([folder], { encoding: 'windows1252' });
  await waitUntilReady(index);
  expect(namesIn(index)).toEqual(['L\u201dwe']);
  await index.start([folder], {});
  await waitUntilReady(index);
  expect(namesIn(index)).toEqual(['L\u00f6we']);
});

test('Q-COR-4: one file has one name, however its address is written', () => {
  if (process.platform === 'win32') {
    expect(fileOf('file:///C:/NAV/a.txt')).toBe('c:\\NAV\\a.txt');
    expect(fileOf('file:///c%3A/NAV/Gr%C3%B6%C3%9Fe%20100%25.txt')).toBe('c:\\NAV\\Größe 100%.txt');
    expect(fileOf('file://server/share/a.txt')).toBe('\\\\server\\share\\a.txt');
  } else {
    expect(fileOf('file:///nav/Gr%C3%B6%C3%9Fe%20100%25.txt')).toBe('/nav/Größe 100%.txt');
  }
  expect(fileOf('vscode-vfs://github/a/b.txt')).toBe('vscode-vfs://github/a/b.txt');
});

test('Q-PER-5: stopped while changed files are read again, the index says that it may be old', async () => {
  const workspace = makeWorkspace(manyTables(300, () => 'Old'));
  await workspace.read();
  for (let i = 0; i < 300; i++) {
    workspace.write(`${i}.txt`, tableText(i + 1, 'New'));
  }
  void workspace.index.filesChanged(
    Array.from({ length: 300 }, (_, i) => ({ uri: workspace.uri(`${i}.txt`), deleted: false })),
  );
  workspace.index.stop();
  expect(workspace.index.status.state).toBe('stopped');
  expect(await workspace.index.ready()).toBe(false);
  await workspace.read();
  expect(new Set(workspace.names())).toEqual(new Set(['New']));
});

test('Q-PER-4: thousands of deleted files are one pass', async () => {
  const count = 5000;
  const workspace = makeWorkspace(manyTables(count, (i) => `T${i}`));
  await workspace.read();
  // Processor time: the clock also counts what other programs do meanwhile.
  const millisecondsFor = (changes: { uri: string; deleted: boolean }[]) => {
    const before = process.cpuUsage();
    void workspace.index.filesChanged(changes);
    const { user, system } = process.cpuUsage(before);
    return (user + system) / 1000;
  };
  // Nothing of these is known, so it can be repeated, and the best try says how fast the code is.
  const unknownFiles = Array.from({ length: count }, (_, i) => ({
    uri: workspace.uri(`other/${i}.js`),
    deleted: true,
  }));
  expect(Math.min(...Array.from({ length: 5 }, () => millisecondsFor(unknownFiles)))).toBeLessThan(300); // it was 1.7 s
  expect(
    millisecondsFor(Array.from({ length: count }, (_, i) => ({ uri: workspace.uri(`${i}.txt`), deleted: true }))),
  ).toBeLessThan(300);
  await waitUntilReady(workspace.index);
  expect(workspace.names()).toEqual([]);
});

test('links are not followed, also when they are new; files with a dot are never read', async () => {
  const workspace = makeWorkspace({ 'a.txt': tableText(1, 'One') });
  await workspace.read();
  symlinkSync(workspace.folder, join(workspace.folder, 'circle'));
  symlinkSync(join(workspace.folder, 'a.txt'), join(workspace.folder, 'b.txt'));
  workspace.write('.c.txt', tableText(2, 'Two'));
  await workspace.index.filesChanged(
    ['circle', 'b.txt', '.c.txt'].map((name) => ({ uri: workspace.uri(name), deleted: false })),
  );
  await waitUntilReady(workspace.index);
  expect([...workspace.index.all()].map(({ file }) => file)).toEqual([join(workspace.folder, 'a.txt')]);
});

test('F-WSP-8: a folder that is away is counted, and what is known in it stays', async () => {
  const workspace = makeWorkspace({ 'sub/a.txt': tableText(1, 'One') });
  const sub = join(workspace.folder, 'sub');
  await workspace.index.start([sub]);
  await waitUntilReady(workspace.index);
  renameSync(sub, join(workspace.folder, 'away'));
  await workspace.index.start();
  await waitUntilReady(workspace.index);
  expect(workspace.index.status).toMatchObject({ failed: 1, objects: 1 });
  renameSync(join(workspace.folder, 'away'), sub);
  await workspace.index.start();
  await waitUntilReady(workspace.index);
  expect(workspace.index.status).toMatchObject({ failed: 0, objects: 1 });
});

test('a file that comes back while everything is read again is known', async () => {
  const workspace = makeWorkspace({
    'a.txt': tableText(1, 'One'),
    ...Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`d${i}/x.txt`, tableText(i + 2, `T${i}`)])),
  });
  await workspace.read();
  rmSync(join(workspace.folder, 'a.txt'));
  const readingAgain = workspace.index.start();
  await delay(1);
  workspace.write('a.txt', tableText(1, 'Back'));
  await Promise.all([readingAgain, workspace.index.filesChanged([{ uri: workspace.uri('a.txt'), deleted: false }])]);
  await waitUntilReady(workspace.index);
  expect(workspace.index.object('Table', 1)?.name).toBe('Back');
});

// ---- the cache (F-WSP-5, C14)

/** The session after the one that wrote the cache. To see what is read again, a file gets another text but keeps its size and time. */
async function twoSessions(
  files: Record<string, string>,
  between: (workspace: ReturnType<typeof makeWorkspace>, cache: string) => void,
) {
  const workspace = makeWorkspace(files);
  const cache = join(workspace.folder, '.kept', 'declarations.bin');
  const runSession = async () => {
    const index = new Index(WORKER, () => {}, cache);
    indexes.push({ index, folder: workspace.folder });
    await index.start([workspace.folder]);
    expect(await index.ready(20_000)).toBe(true);
    return index;
  };
  for (const name of Object.keys(files)) {
    utimesSync(join(workspace.folder, name), OLD, OLD);
  }
  await runSession();
  for (let i = 0; !existsSync(cache) && i < 500; i++) {
    await delay(10);
  }
  expect(existsSync(cache)).toBe(true);
  between(workspace, cache);
  const index = await runSession();
  return { ...workspace, index, cache, names: namesIn(index) };
}
/** Another text that nobody can see from outside. */
const OLD = new Date('2020-02-02T02:02:02Z');
const replaceSecretly = (path: string, text: string) => {
  const { size, mtimeMs } = statSync(path);
  writeFileSync(path, text);
  utimesSync(path, OLD, OLD);
  expect(statSync(path)).toMatchObject({ size, mtimeMs });
};

test('F-WSP-5, C14: after a restart only what has changed is read', async () => {
  const next = await twoSessions(
    {
      'a.txt': tableText(1, 'One', 'F'),
      'b.txt': tableText(2, 'Two'),
      'c.txt': tableText(3, 'Three'),
      'letter.txt': 'Dear Sir',
    },
    (workspace) => {
      replaceSecretly(join(workspace.folder, 'a.txt'), tableText(1, 'Uno', 'F'));
      workspace.write('b.txt', tableText(2, 'Second'));
      rmSync(join(workspace.folder, 'c.txt'));
      workspace.write('d.txt', tableText(4, 'Four'));
    },
  );
  expect(next.names).toEqual(['Four', 'One', 'Second']);
  expect(next.index.object('Table', 1)?.fields).toMatchObject([{ name: 'F' }]);
  expect(next.index.status).toMatchObject({ state: 'ready', files: 3, objects: 3, failed: 0 });
  await next.index.start(undefined, { anew: true });
  await waitUntilReady(next.index); // the command reads everything
  expect(namesIn(next.index)).toEqual(['Four', 'Second', 'Uno']);
});
test.each<[string, (cache: string) => void]>([
  ['cut off', (cache) => writeFileSync(cache, readFileSync(cache).subarray(0, -9))],
  [
    'with a wrong byte',
    (cache) => {
      const bytes = readFileSync(cache);
      bytes[bytes.length >> 1] ^= 1;
      writeFileSync(cache, bytes);
    },
  ],
  ['empty', (cache) => writeFileSync(cache, '')],
  ['something else', (cache) => writeFileSync(cache, 'x'.repeat(5000))],
])('F-WSP-5: a cache that is %s is thrown away', async (_, damage) => {
  const next = await twoSessions({ 'a.txt': tableText(1, 'One'), 'b.txt': tableText(2, 'Two') }, (workspace, cache) => {
    replaceSecretly(join(workspace.folder, 'a.txt'), tableText(1, 'Uno'));
    damage(cache);
  });
  expect(next.names).toEqual(['Two', 'Uno']);
});

test('C14: a file that changes while the cache is loaded is read again', async () => {
  const next = await twoSessions({ 'a.txt': tableText(1, 'Old'), 'b.txt': tableText(2, 'Same') }, () => {});
  const index = new Index(WORKER, () => {}, next.cache);
  indexes.push({ index, folder: next.folder });
  let release = () => {};
  gate.open = new Promise((done) => {
    release = done;
  });
  try {
    const started = index.start([next.folder]);
    await delay(300); // every file has been looked at, if that comes first
    next.write('a.txt', tableText(1, 'Newer'));
    await index.filesChanged([{ uri: next.uri('a.txt'), deleted: false }]);
    await expect.poll(() => index.named('Table', 'Newer')?.id, { timeout: 30_000 }).toBe(1);
    release();
    await started;
    await waitUntilReady(index);
    expect(namesIn(index)).toEqual(['Newer', 'Same']);
  } finally {
    release();
    gate.open = Promise.resolve();
  }
});

test('F-WSP-5: a cache of another build or code page is not used, and a long file comes back whole', async () => {
  const workspace = makeWorkspace({ 'program.ts': 'one' });
  const cache = join(workspace.folder, 'c.bin');
  const program = join(workspace.folder, 'program.ts');
  const objects = declarations(
    new CalDocument(Array.from({ length: 900 }, (_, i) => tableText(i + 1, `T${i}`, 'A', 'B', 'C')).join('')),
  );
  await saveCache(cache, program, 'cp850', [
    ['/a.txt', { size: 1, time: 2.5, objects }],
    ['/b.txt', { size: 3, time: 4 }],
  ]);
  const loaded = await loadCache(cache, program, 'cp850');
  expect(loaded.get('/a.txt')).toEqual({ size: 1, time: 2.5, objects });
  expect(loaded.get('/b.txt')).toEqual({ size: 3, time: 4, objects: undefined });
  expect((await loadCache(cache, program, 'windows1252')).size).toBe(0);
  workspace.write('program.ts', 'another');
  expect((await loadCache(cache, program, 'cp850')).size).toBe(0);
});

test('F-WSP-5: 2,000 files that change at once, as when a branch is switched', async () => {
  const count = 2000;
  const workspace = makeWorkspace(manyTables(count, () => 'Old'));
  await workspace.read();
  for (let i = 0; i < count; i++) {
    workspace.write(`${i}.txt`, tableText(i + 1, 'Newer'));
  }
  await workspace.index.filesChanged(
    Array.from({ length: count }, (_, i) => ({ uri: workspace.uri(`${i}.txt`), deleted: false })),
  );
  await waitUntilReady(workspace.index);
  expect(new Set(workspace.names())).toEqual(new Set(['Newer']));
  expect(workspace.index.status).toMatchObject({ files: count, objects: count, waiting: 0 });
});

test('Q-PER-3: a file of 16 MB and more is shared by the threads', async () => {
  const comment = `// ${'x'.repeat(200)}\r\n`;
  const largeCodeunit = (id: number) =>
    `OBJECT Codeunit ${id} C${id}\r\n{\r\n  CODE\r\n  {\r\n    PROCEDURE P${id}@1();\r\n    BEGIN\r\n${comment.repeat(400)}    END;\r\n\r\n    BEGIN\r\n    END.\r\n  }\r\n}\r\n`;
  const count = Math.ceil(LARGE_FILE_BYTES / largeCodeunit(1).length) + 5;
  const workspace = makeWorkspace({
    'all.txt': Array.from({ length: count }, (_, i) => largeCodeunit(i + 1)).join(''),
  });
  await workspace.read();
  const objects = [...workspace.index.all()].map(({ object }) => object);
  const height = largeCodeunit(1).split('\r\n').length - 1;
  expect(objects.map(({ id }) => id)).toEqual(Array.from({ length: count }, (_, i) => i + 1));
  expect(
    objects.every(
      ({ at, functions }, i) => unpack(at).line === i * height && unpack(functions[0].at).line === i * height + 4,
    ),
  ).toBe(true);
});
