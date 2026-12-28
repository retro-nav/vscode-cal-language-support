// Downloads the Microsoft NAV 2018 reference pages listed in sources.json into .cache (never committed).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const BASE = 'https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/';
const CACHE = '.cache/nav2018-docs';
const PACE_MS = 350;
const ATTEMPTS = 8;

const sources: Record<string, string[]> = JSON.parse(readFileSync('tools/catalog/sources.json', 'utf8')).nav2018;
mkdirSync(CACHE, { recursive: true });

const failed: string[] = [];
let fetched = 0;
for (const slug of new Set(Object.values(sources).flat())) {
  const file = join(CACHE, `${slug}.md`);
  if (existsSync(file)) {
    continue;
  }
  const text = await download(slug);
  if (text === undefined) {
    failed.push(slug);
  } else {
    writeFileSync(file, text);
    fetched++;
  }
  await sleep(PACE_MS);
}
console.log(`fetched ${fetched}, failed ${failed.length}`);
if (failed.length > 0) {
  console.error(failed.join('\n'));
  process.exit(1);
}

async function download(slug: string): Promise<string | undefined> {
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    // No answer is no error yet: the server is asked again.
    const response = await fetch(`${BASE}${slug}?accept=text/markdown`).catch(() => undefined);
    if (response?.ok) {
      return response.text();
    }
    if (response?.status === 404) {
      return undefined;
    }
    await sleep(Math.max(Number(response?.headers.get('retry-after') ?? 0), attempt * 5) * 1000);
  }
  return undefined;
}
