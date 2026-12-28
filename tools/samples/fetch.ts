// Downloads public C/AL under an open licence, for reading only: the files listed in sources.json, each at a fixed commit.
// They stay in samples/, which is not committed. Nothing from them may enter the repository (ADR 0004).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

interface Source {
  repository: string;
  commit: string;
  licence: string;
  files: string[];
}
interface Download {
  url: string;
  target: string;
}
const ROOT = resolve('samples');
const AT_ONCE = 4;
const FIRST_WAIT_SECONDS = 2;
const LONGEST_WAIT_SECONDS = 32;
const LONGEST_ASKED_SECONDS = 60;
const ANSWER_LIMIT_MS = 30_000;
const giveUp = Date.now() + 180_000;

const sources: Source[] = JSON.parse(readFileSync('tools/samples/sources.json', 'utf8'));
const downloads = sources.flatMap(({ repository, commit, files }) =>
  files.map((file): Download => {
    const path = file.split('/').map(encodeURIComponent).join('/');
    return {
      url: `https://raw.githubusercontent.com/${repository}/${commit}/${path}`,
      target: join(ROOT, repository, commit.slice(0, 7), file),
    };
  }),
);
const failed: string[] = [];
let fetched = 0;
let alreadyThere = 0;

type Answer = { is: 'data'; data: Uint8Array } | { is: 'failed'; why: string; isFinal: boolean; waitSeconds: number };

async function request(url: string): Promise<Answer> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(ANSWER_LIMIT_MS) });
    if (response.ok) {
      return { is: 'data', data: new Uint8Array(await response.arrayBuffer()) };
    }
    return {
      is: 'failed',
      why: String(response.status),
      isFinal: response.status !== 429 && response.status < 500,
      waitSeconds: Number(response.headers.get('retry-after')) || 0,
    };
  } catch {
    // No answer, or only a part of one: worth another try, and reported when that fails too.
    return { is: 'failed', why: 'no answer', isFinal: false, waitSeconds: 0 };
  }
}

/** The server is sometimes busy (429, 503) or does not answer: asks again after 2, 4, 8, 16 and 32 seconds, or later if it says so. */
async function download(url: string): Promise<Uint8Array | string> {
  for (let wait = FIRST_WAIT_SECONDS; ; wait *= 2) {
    const answer = await request(url);
    if (answer.is === 'data') {
      return answer.data;
    }
    if (answer.isFinal || wait > LONGEST_WAIT_SECONDS || Date.now() > giveUp) {
      return answer.why;
    }
    const seconds = Math.min(LONGEST_ASKED_SECONDS, Math.max(wait, answer.waitSeconds));
    await sleep(seconds * 1000 * (1 + Math.random() / 4));
  }
}

async function fetchSample({ url, target }: Download): Promise<void> {
  if (!target.startsWith(ROOT + sep)) {
    throw new Error(`outside samples/: ${target}`);
  }
  if (existsSync(target)) {
    alreadyThere++;
    return;
  }
  const result = await download(url);
  if (typeof result === 'string') {
    failed.push(`${result} ${url}`);
    return;
  }
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, result);
  fetched++;
}

async function work(): Promise<void> {
  for (let next = downloads.pop(); next; next = downloads.pop()) {
    await fetchSample(next);
  }
}
await Promise.all(Array.from({ length: AT_ONCE }, work));
console.log(`fetched ${fetched}, already there ${alreadyThere}, failed ${failed.length}`);
if (failed.length) {
  console.error(failed.join('\n'));
  process.exit(1);
}
