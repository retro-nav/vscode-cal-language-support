// The index on a real folder, with real threads (F-WSP-4, F-WSP-8).
import { mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, expect, test } from 'vitest';
import { CalDocument, declarations } from '@cal/core';
import { Index, fileOf } from '../src/index.ts';

const worker = resolve('packages/server/src/worker.ts');
const made: { index: Index; dir: string }[] = [];
afterEach(() => { for (const { index, dir } of made.splice(0)) { index.stop(); rmSync(dir, { recursive: true, force: true }); } });
const table = (id: number, name: string, ...fields: string[]) => `OBJECT Table ${id} ${name}\r\n{\r\n  FIELDS\r\n  {\r\n${fields.map((f, i) => `    { ${i + 1}   ;   ;${f} ;Code20 }\r\n`).join('')}  }\r\n}\r\n`;
function folder(files: Record<string, string | Uint8Array>, program = worker) {
  const dir = mkdtempSync(join(tmpdir(), 'cal-')), index = new Index(program), uri = (name: string) => pathToFileURL(join(dir, name)).href;
  made.push({ index, dir });
  const write = (name: string, text: string | Uint8Array) => { mkdirSync(join(dir, name, '..'), { recursive: true }); writeFileSync(join(dir, name), text); };
  for (const [name, text] of Object.entries(files)) write(name, text);
  return { dir, index, uri, write, names: () => [...index.all()].map(f => f.object.name).sort(), read: async () => { await index.start([dir]); expect(await index.ready(20_000)).toBe(true); } };
}
const settled = async (index: Index) => expect(await index.ready(20_000)).toBe(true);

test('F-WSP-4: finds the C/AL in all folders, and leaves everything else alone', async () => {
  const f = folder({
    'a.txt': table(1, 'One'), 'deep/er/b.CAL': table(2, 'Two'), 'c.Nav': table(3, 'Three') + table(4, 'Four'), 'letter.txt': 'Dear OBJECT Table 18', 'empty.txt': '',
    'code.al': table(5, 'Five'), '._a.txt': table(9, 'Nine'), 'noted.cal': `// exported by Bob\r\n${table(10, 'Noted')}`, '.git/x.txt': table(6, 'Six'), 'node_modules/y.txt': table(7, 'Seven'), 'utf16.txt': Buffer.from(`\ufeff${table(8, 'Āžuols')}`, 'utf16le'),
  });
  symlinkSync(f.dir, join(f.dir, 'circle'));
  expect(f.index.status.state).toBe('none');
  await f.read();
  expect(f.names()).toEqual(['Four', 'Noted', 'One', 'Three', 'Two', 'Āžuols']);
  expect(f.index.status).toMatchObject({ state: 'ready', objects: 6, failed: 0, waiting: 0 });
  expect(f.index.object('table', 4)?.name).toBe('Four');
  expect(f.index.named('Table', 'fOUR')?.id).toBe(4);
  expect(f.index.object('Page', 4)).toBeUndefined();
});

test('files that are written, created and deleted are followed, and so are whole folders', async () => {
  const f = folder({ 'a.txt': table(1, 'One'), 'sub/b.txt': table(2, 'Two'), 'sub/c.txt': table(3, 'Three') });
  await f.read();
  f.write('a.txt', table(1, 'Uno')); f.write('d.txt', table(4, 'Four'));
  await Promise.all([f.index.filesChanged([{ uri: f.uri('a.txt'), deleted: false }]), f.index.filesChanged([{ uri: f.uri('d.txt'), deleted: false }])]);
  await settled(f.index);
  expect(f.names()).toEqual(['Four', 'Three', 'Two', 'Uno']);
  expect(f.index.named('Table', 'One')).toBeUndefined();
  // A folder that moves is two events, and none for its files.
  renameSync(join(f.dir, 'sub'), join(f.dir, 'moved'));
  await f.index.filesChanged([{ uri: f.uri('sub'), deleted: true }]);
  expect(f.names()).toEqual(['Four', 'Uno']);
  await f.index.filesChanged([{ uri: f.uri('moved'), deleted: false }]);
  await settled(f.index);
  expect(f.names()).toEqual(['Four', 'Three', 'Two', 'Uno']);
  // Deleted between the event and the reading.
  rmSync(join(f.dir, 'd.txt'));
  await f.index.filesChanged([{ uri: f.uri('d.txt'), deleted: false }]);
  rmSync(join(f.dir, 'a.txt'));
  await f.index.filesChanged([{ uri: f.uri('a.txt'), deleted: true }]);
  await settled(f.index);
  expect(f.index.status).toMatchObject({ files: 2, objects: 2 });
  await f.index.start(); await settled(f.index);
  expect(f.names()).toEqual(['Three', 'Two']);
});

test('the last of many quick changes counts', async () => {
  const f = folder({ 'a.txt': table(1, 'Zero') });
  await f.read();
  const all: Promise<void>[] = [];
  for (let i = 1; i <= 50; i++) { f.write('a.txt', table(1, `Name ${i}`)); all.push(f.index.filesChanged([{ uri: f.uri('a.txt'), deleted: false }])); if (i % 10 === 0) await new Promise(r => setTimeout(r, 15)); }
  await Promise.all(all); await settled(f.index);
  expect(f.names()).toEqual(['Name 50']);
});

test('unsaved text counts, also while files are read, until the document is closed', async () => {
  const f = folder({ 'a.txt': table(1, 'File', 'Old') });
  let text = table(1, 'Unsaved', 'New'), asked = 0;
  f.index.opened(f.uri('a.txt'), () => { asked++; return declarations(new CalDocument(text)); });
  await f.read();
  expect(f.index.object('Table', 1)).toMatchObject({ name: 'Unsaved', fields: [{ name: 'New' }] });
  expect(f.names()).toEqual(['Unsaved']);
  const before = asked;
  for (let i = 0; i < 100; i++) f.index.edited(f.uri('a.txt'));
  expect(asked).toBe(before); // typing costs nothing until somebody asks
  text = table(1, 'Again');
  f.index.edited(f.uri('a.txt'));
  expect(f.names()).toEqual(['Again']);
  f.index.closed(f.uri('a.txt'));
  expect(f.names()).toEqual(['File']);
  f.index.opened('untitled:Untitled-1', () => declarations(new CalDocument(table(9, 'Nowhere'))));
  expect(f.names()).toEqual(['File', 'Nowhere']);
  f.index.closed('untitled:Untitled-1');
  expect(f.names()).toEqual(['File']);
});

test('OBJ-080: two files with the same object are both known, the open one first', async () => {
  const f = folder({ 'b.txt': table(1, 'Second'), 'a.txt': table(1, 'First') });
  await f.read();
  expect(f.index.objects('Table', 1).map(o => o.object.name)).toEqual(['First', 'Second']);
  f.index.opened(f.uri('b.txt'), () => declarations(new CalDocument(table(1, 'Second'))));
  expect(f.index.objects('Table', 1).map(o => o.object.name)).toEqual(['Second', 'First']);
  expect(f.index.object('Table', 1)?.name).toBe('Second');
});

test('Q-PER-4: reading can be stopped, and started again', async () => {
  const f = folder(Object.fromEntries(Array.from({ length: 600 }, (_, i) => [`${i}.txt`, table(i + 1, `T${i}`)])));
  const reading = f.index.start([f.dir]);
  f.index.stop();
  await reading;
  expect(f.index.status).toMatchObject({ state: 'stopped', waiting: 0 });
  expect(await f.index.ready()).toBe(false);
  await f.read();
  expect(f.index.status).toMatchObject({ state: 'ready', files: 600, objects: 600 });
});

test('Q-PER-5: a question waits for the index only as long as it says', async () => {
  const f = folder(Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`${i}.txt`, table(i + 1, `T${i}`)])));
  void f.index.start([f.dir]);
  const started = performance.now();
  expect(await f.index.ready(1)).toBe(false);
  expect(performance.now() - started).toBeLessThan(500);
  await settled(f.index);
});

test('Q-COR-3: a file that ends its thread is given up, and the others are read', async () => {
  const f = folder({}), program = join(f.dir, 'program.ts');
  writeFileSync(program, `import { parentPort } from 'node:worker_threads';\nparentPort.on('message', job => { if (!job) return; if (job.files.some(x => x.path.includes('bad'))) process.exit(1); parentPort.postMessage({ done: true, parts: job.files.map(x => ({ ...x, state: 'read', objects: [{ type: 'Table', id: 1, name: x.path.slice(-5, -4), at: 0, table: 1, fields: [], functions: [], columns: [] }] })) }); });\n`);
  const g = folder({ 'a.txt': '', 'b.txt': '', 'bad.txt': '', 'c.txt': '' }, program);
  await g.read();
  expect(g.names()).toEqual(['a', 'b', 'c']);
  expect(g.index.status.failed).toBe(1);
});

test('Q-COR-4: one file has one name, however its address is written', () => {
  if (process.platform === 'win32') expect(fileOf('file:///C:/NAV/a.txt')).toBe(fileOf('file:///c%3A/NAV/a.txt'));
  expect(fileOf('file:///nav/Gr%C3%B6%C3%9Fe%20100%25.txt')).toBe('/nav/Größe 100%.txt');
  expect(fileOf('vscode-vfs://github/a/b.txt')).toBe('vscode-vfs://github/a/b.txt');
});

test('Q-PER-5: stopped while changed files are read again, the index says that it may be old', async () => {
  const f = folder(Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`${i}.txt`, table(i + 1, 'Old')])));
  await f.read();
  for (let i = 0; i < 300; i++) f.write(`${i}.txt`, table(i + 1, 'New'));
  void f.index.filesChanged(Array.from({ length: 300 }, (_, i) => ({ uri: f.uri(`${i}.txt`), deleted: false })));
  f.index.stop();
  expect(f.index.status.state).toBe('stopped');
  expect(await f.index.ready()).toBe(false);
  await f.read();
  expect(new Set(f.names())).toEqual(new Set(['New']));
});

test('Q-PER-4: thousands of deleted files are one pass', async () => {
  const n = 5000, f = folder(Object.fromEntries(Array.from({ length: n }, (_, i) => [`${i}.txt`, table(i + 1, `T${i}`)])));
  await f.read();
  let started = performance.now();
  void f.index.filesChanged(Array.from({ length: n }, (_, i) => ({ uri: f.uri(`other/${i}.js`), deleted: true })));
  expect(performance.now() - started).toBeLessThan(300); // it was 1.7 s
  started = performance.now();
  void f.index.filesChanged(Array.from({ length: n }, (_, i) => ({ uri: f.uri(`${i}.txt`), deleted: true })));
  expect(performance.now() - started).toBeLessThan(300);
  await settled(f.index);
  expect(f.names()).toEqual([]);
});

test('links are not followed, also when they are new; files with a dot are never read', async () => {
  const f = folder({ 'a.txt': table(1, 'One') });
  await f.read();
  symlinkSync(f.dir, join(f.dir, 'circle')); symlinkSync(join(f.dir, 'a.txt'), join(f.dir, 'b.txt')); f.write('.c.txt', table(2, 'Two'));
  await f.index.filesChanged(['circle', 'b.txt', '.c.txt'].map(n => ({ uri: f.uri(n), deleted: false })));
  await settled(f.index);
  expect([...f.index.all()].map(o => o.file)).toEqual([join(f.dir, 'a.txt')]);
});

test('F-WSP-8: a folder that is away is counted, and what is known in it stays', async () => {
  const f = folder({ 'sub/a.txt': table(1, 'One') }), sub = join(f.dir, 'sub');
  await f.index.start([sub]); await settled(f.index);
  renameSync(sub, join(f.dir, 'away'));
  await f.index.start(); await settled(f.index);
  expect(f.index.status).toMatchObject({ failed: 1, objects: 1 });
  renameSync(join(f.dir, 'away'), sub);
  await f.index.start(); await settled(f.index);
  expect(f.index.status).toMatchObject({ failed: 0, objects: 1 });
});

test('a file that comes back while everything is read again is known', async () => {
  const f = folder({ 'a.txt': table(1, 'One'), ...Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`d${i}/x.txt`, table(i + 2, `T${i}`)])) });
  await f.read();
  rmSync(join(f.dir, 'a.txt'));
  const again = f.index.start();
  await new Promise(r => setTimeout(r, 1));
  f.write('a.txt', table(1, 'Back'));
  await Promise.all([again, f.index.filesChanged([{ uri: f.uri('a.txt'), deleted: false }])]);
  await settled(f.index);
  expect(f.index.object('Table', 1)?.name).toBe('Back');
});
