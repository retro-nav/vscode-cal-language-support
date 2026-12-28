// Downloads the parts of Microsoft's NAV 2018 package that serve as evidence, into .cache/nav2018-product (never committed).
// The platform archive is read by byte range, so only the needed files are transferred.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { inflateRawSync } from 'node:zlib';

const VERSION = '11.0.49618.0';
const BASE = `https://bcartifacts-exdbf9fwegejdqak.b02.azurefd.net/onprem/${VERSION}`;
const OUT = '.cache/nav2018-product';

const PLATFORM: [RegExp, string][] = [
  [/RoleTailored Client\/fin\.(stx|etx)$/i, 'platform'],
  [/ApplicationMergeUtilities\/demodata\/(ORIGINAL|MODIFIED|TARGET)\/\w+\.TXT$/i, 'exports'],
];
const DATABASE: [RegExp, string][] = [[/\.bak$/i, 'database']];

async function range(url: string, from: number, to: number): Promise<Buffer> {
  const r = await fetch(url, { headers: { Range: `bytes=${from}-${to}` } });
  if (r.status !== 206) {
    throw new Error(`${url}: expected a partial response, got ${r.status}`);
  }
  return Buffer.from(await r.arrayBuffer());
}

async function extract(url: string, wanted: [RegExp, string][]) {
  const size = Number((await fetch(url, { method: 'HEAD' })).headers.get('content-length'));
  const tailAt = Math.max(0, size - 66_000);
  const tail = await range(url, tailAt, size - 1);
  const end = tail.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
  if (end < 0) {
    throw new Error(`${url}: no zip directory`);
  }
  const at = tail.readUInt32LE(end + 16);
  const directory = await range(url, at, at + tail.readUInt32LE(end + 12) - 1);
  for (let p = 0; p + 46 <= directory.length; ) {
    const [packed, nameLength, extraLength, commentLength, offset] = [
      directory.readUInt32LE(p + 20),
      directory.readUInt16LE(p + 28),
      directory.readUInt16LE(p + 30),
      directory.readUInt16LE(p + 32),
      directory.readUInt32LE(p + 42),
    ];
    const method = directory.readUInt16LE(p + 10);
    const name = directory.toString('utf8', p + 46, p + 46 + nameLength).replaceAll('\\', '/');
    p += 46 + nameLength + extraLength + commentLength;
    const match = wanted.find(([pattern]) => pattern.test(name));
    if (!match) {
      continue;
    }
    const group = /demodata\/(\w+)\//i.exec(name)?.[1];
    const target = join(
      OUT,
      match[1],
      ...(group ? [group.toLowerCase()] : []),
      match[1] === 'database' ? 'cronus.bak' : basename(name),
    );
    if (existsSync(target)) {
      continue;
    }
    const local = await range(url, offset, offset + 29);
    const start = offset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28);
    const data = await range(url, start, start + packed - 1);
    mkdirSync(join(target, '..'), { recursive: true });
    writeFileSync(target, method === 0 ? data : inflateRawSync(data));
    console.log(target);
  }
}

await extract(`${BASE}/platform`, PLATFORM);
await extract(`${BASE}/w1`, DATABASE);
