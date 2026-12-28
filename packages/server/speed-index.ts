// Measures Q-PER-3: the first index of 300 MB in 10,000 files, made from the objects of cal-open-library. `node speed-index.ts [workers …]`
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { CalDocument, K, Names, type ObjectDeclaration, childrenOf, declarations, decode, detectEncoding } from '../core/src/index.ts';

const FILES = 10_000, SIZE = 300e6, dir = '/tmp/export';

/** Whole objects, their code made longer with functions of other objects, each with a number and name of its own. */
function make() {
  const library = 'corpus/cal-open-library/BaseApp', objects: string[] = [], functions: string[] = [];
  for (const f of readdirSync(library).filter(n => /\.txt$/i.test(n)).sort()) {
    const text = readFileSync(join(library, f), 'latin1'), doc = new CalDocument(text);
    if (doc.problems().length) continue;
    objects.push(text);
    for (const o of childrenOf({ node: doc.root, start: 0 })) for (const s of childrenOf(o)) if (s.node.kind === K.Section) for (const p of childrenOf(s)) if (p.node.kind === K.Function) functions.push(doc.slice(p));
  }
  mkdirSync(dir, { recursive: true });
  let n = 0, bytes = 0;
  for (let i = 0; i < FILES; i++) {
    let text = objects[i % objects.length].replace(/^OBJECT (\w+) \d+ (.*)$/m, (_, type, name) => `OBJECT ${type} ${50000 + i} ${name.trim()} ${i}`);
    const end = text.search(/[\r\n] {4}BEGIN\s+(?:\{|END\.)/) + 1, wanted = SIZE / FILES * (0.2 + 1.6 * ((i * 0.618) % 1)), more: string[] = [];
    if (end > 0) for (let size = text.length; size < wanted; n++) { const f = functions[n % functions.length].replace(/(PROCEDURE )("?)(\w+)/, `$1$2$3${n % 5000}`); more.push(`    ${f}\r\n\r\n`); size += f.length + 8; }
    text = text.slice(0, end) + more.join('') + text.slice(end);
    bytes += text.length;
    writeFileSync(join(dir, `${i}.txt`), text, 'latin1');
  }
  return bytes;
}
function read(files: string[]) {
  const names = new Names(), found: { file: string; objects: ObjectDeclaration[] }[] = [];
  for (const f of files) { const bytes = new Uint8Array(readFileSync(join(dir, f))); found.push({ file: f, objects: declarations(CalDocument.declarations(decode(bytes, detectEncoding(bytes).encoding)), names) }); }
  return found;
}
if (!isMainThread) {
  parentPort!.on('message', (files: string[] | null) => { if (files) parentPort!.postMessage(read(files)); else parentPort!.close(); });
} else if (process.argv[2] === 'one') {
  // One measurement in a process of its own, so that memory is its own as well.
  const jobs = Number(process.argv[3]), files = readdirSync(dir), start = performance.now();
  let all: { file: string; objects: ObjectDeclaration[] }[] = [], longest = 0;
  if (!jobs) all = read(files);
  else {
    const batches: string[][] = [];
    for (let i = 0; i < files.length; i += 100) batches.push(files.slice(i, i + 100));
    let last = performance.now();
    const beat = setInterval(() => { const now = performance.now(); longest = Math.max(longest, now - last - 5); last = now; }, 5);
    await Promise.all(Array.from({ length: jobs }, () => new Promise<void>((done, failed) => {
      const w = new Worker(new URL(import.meta.url), { workerData });
      const next = () => { const b = batches.pop(); w.postMessage(b ?? null); };
      w.on('message', found => { all.push(...found); next(); }); w.on('error', failed); w.on('exit', () => done());
      next();
    })));
    clearInterval(beat);
  }
  const time = performance.now() - start;
  let functions = 0, fields = 0;
  for (const f of all) for (const o of f.objects) { functions += o.functions.length; fields += o.fields.length; }
  const peak = process.resourceUsage().maxRSS / 1024;
  globalThis.gc?.();
  console.log(`${jobs || 'no'} worker(s): ${(time / 1000).toFixed(1)} s, peak ${peak.toFixed(0)} MB, kept ${(process.memoryUsage().heapUsed / 1e6).toFixed(0)} MB, main thread busy at most ${longest.toFixed(0)} ms; ${all.length} files, ${functions} functions, ${fields} fields`);
} else {
  const { execFileSync } = await import('node:child_process');
  console.log(`${(make() / 1e6).toFixed(0)} MB in ${FILES} files`);
  for (const jobs of process.argv.length > 2 ? process.argv.slice(2) : ['0', '1', '2', '4']) execFileSync(process.execPath, ['--expose-gc', import.meta.filename, 'one', jobs], { stdio: 'inherit' });
}
