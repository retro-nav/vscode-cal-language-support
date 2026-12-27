// Downloads public C/AL under an open licence, for reading only: the files listed in sources.json, each at a fixed commit.
// They stay in samples/, which is not committed. Nothing from them may enter the repository (ADR 0004).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';

interface Source { repository: string; commit: string; licence: string; files: string[] }
const root = resolve('samples'), failed: string[] = [];
let fetched = 0, there = 0;

const wanted = (JSON.parse(readFileSync('tools/samples/sources.json', 'utf8')) as Source[]).flatMap(s => s.files.map(f => ({
  url: `https://raw.githubusercontent.com/${s.repository}/${s.commit}/${f.split('/').map(encodeURIComponent).join('/')}`,
  to: join(root, s.repository, s.commit.slice(0, 7), f),
})));
async function next(): Promise<void> {
  for (let w = wanted.pop(); w; w = wanted.pop()) {
    if (!w.to.startsWith(root + sep)) throw new Error(`outside samples/: ${w.to}`);
    if (existsSync(w.to)) { there++; continue; }
    const response = await fetch(w.url).catch(() => undefined);
    if (!response?.ok) { failed.push(`${response?.status ?? 'no answer'} ${w.url}`); continue; }
    mkdirSync(dirname(w.to), { recursive: true });
    writeFileSync(w.to, new Uint8Array(await response.arrayBuffer()));
    fetched++;
  }
}
await Promise.all(Array.from({ length: 4 }, next));
console.log(`fetched ${fetched}, already there ${there}, failed ${failed.length}`);
if (failed.length) { console.error(failed.join('\n')); process.exit(1); }
