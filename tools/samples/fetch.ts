// Downloads public C/AL under an open licence, for reading only: the files listed in sources.json, each at a fixed commit.
// They stay in samples/, which is not committed. Nothing from them may enter the repository (ADR 0004).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';

interface Source {
  repository: string;
  commit: string;
  licence: string;
  files: string[];
}
const root = resolve('samples');
const failed: string[] = [];
let fetched = 0;
let there = 0;

const wanted = (JSON.parse(readFileSync('tools/samples/sources.json', 'utf8')) as Source[]).flatMap((s) =>
  s.files.map((f) => ({
    url: `https://raw.githubusercontent.com/${s.repository}/${s.commit}/${f.split('/').map(encodeURIComponent).join('/')}`,
    to: join(root, s.repository, s.commit.slice(0, 7), f),
  })),
);
const giveUp = Date.now() + 180_000;
/** The server is sometimes busy (429, 503) or does not answer: asks again after 2, 4, 8, 16 and 32 seconds, or later if it says so. */
async function download(url: string): Promise<Uint8Array | string> {
  for (let wait = 2; ; wait *= 2) {
    let problem = 'no answer';
    let asked = 0;
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (response.ok) {
        return new Uint8Array(await response.arrayBuffer());
      }
      problem = String(response.status);
      if (response.status !== 429 && response.status < 500) {
        return problem; // asking again will not help
      }
      asked = Number(response.headers.get('retry-after')) || 0;
    } catch {
      /* no answer, or only a part of one */
    }
    if (wait > 32 || Date.now() > giveUp) {
      return problem;
    }
    await new Promise((done) => setTimeout(done, Math.min(60, Math.max(wait, asked)) * 1000 * (1 + Math.random() / 4)));
  }
}
async function next(): Promise<void> {
  for (let w = wanted.pop(); w; w = wanted.pop()) {
    if (!w.to.startsWith(root + sep)) {
      throw new Error(`outside samples/: ${w.to}`);
    }
    if (existsSync(w.to)) {
      there++;
      continue;
    }
    const found = await download(w.url);
    if (typeof found === 'string') {
      failed.push(`${found} ${w.url}`);
      continue;
    }
    mkdirSync(dirname(w.to), { recursive: true });
    writeFileSync(w.to, found);
    fetched++;
  }
}
await Promise.all(Array.from({ length: 4 }, next));
console.log(`fetched ${fetched}, already there ${there}, failed ${failed.length}`);
if (failed.length) {
  console.error(failed.join('\n'));
  process.exit(1);
}
