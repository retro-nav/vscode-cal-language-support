// Downloads the parts of Microsoft's NAV 2018 package that serve as evidence, into .cache/nav2018-product (never committed).
// The platform archive is read by byte range, so only the needed files are transferred.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { inflateRawSync } from 'node:zlib';

const VERSION = '11.0.49618.0';
const BASE = `https://bcartifacts-exdbf9fwegejdqak.b02.azurefd.net/onprem/${VERSION}`;
const OUT = '.cache/nav2018-product';

/** Files of an archive that are wanted, and the folder that each goes to. */
type Wanted = [pattern: RegExp, folder: string][];
const DATABASE_FOLDER = 'database';
const PLATFORM: Wanted = [
  [/RoleTailored Client\/fin\.(stx|etx)$/i, 'platform'],
  [/ApplicationMergeUtilities\/demodata\/(ORIGINAL|MODIFIED|TARGET)\/\w+\.TXT$/i, 'exports'],
];
const DATABASE: Wanted = [[/\.bak$/i, DATABASE_FOLDER]];

// Sizes and places in the ZIP format.
const LONGEST_TAIL = 66_000;
const END_OF_DIRECTORY = Buffer.from('PK\x05\x06', 'latin1');
const DIRECTORY_ENTRY_LENGTH = 46;
const LOCAL_HEADER_LENGTH = 30;
const STORED = 0;

interface ArchiveFile {
  name: string;
  method: number;
  packedSize: number;
  offset: number;
}

async function fetchRange(url: string, from: number, to: number): Promise<Buffer> {
  const response = await fetch(url, { headers: { Range: `bytes=${from}-${to}` } });
  if (response.status !== 206) {
    throw new Error(`${url}: expected a partial response, got ${response.status}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

/** The directory stands at the end of the archive. */
async function fetchDirectory(url: string): Promise<Buffer> {
  const size = Number((await fetch(url, { method: 'HEAD' })).headers.get('content-length'));
  const tail = await fetchRange(url, Math.max(0, size - LONGEST_TAIL), size - 1);
  const end = tail.lastIndexOf(END_OF_DIRECTORY);
  if (end < 0) {
    throw new Error(`${url}: no zip directory`);
  }
  const length = tail.readUInt32LE(end + 12);
  const start = tail.readUInt32LE(end + 16);
  return fetchRange(url, start, start + length - 1);
}

function* filesOf(directory: Buffer): Generator<ArchiveFile> {
  for (let at = 0; at + DIRECTORY_ENTRY_LENGTH <= directory.length; ) {
    const nameStart = at + DIRECTORY_ENTRY_LENGTH;
    const nameEnd = nameStart + directory.readUInt16LE(at + 28);
    const extraLength = directory.readUInt16LE(at + 30);
    const commentLength = directory.readUInt16LE(at + 32);
    yield {
      name: directory.toString('utf8', nameStart, nameEnd).replaceAll('\\', '/'),
      method: directory.readUInt16LE(at + 10),
      packedSize: directory.readUInt32LE(at + 20),
      offset: directory.readUInt32LE(at + 42),
    };
    at = nameEnd + extraLength + commentLength;
  }
}

async function fetchFile(url: string, { method, packedSize, offset }: ArchiveFile): Promise<Buffer> {
  const header = await fetchRange(url, offset, offset + LOCAL_HEADER_LENGTH - 1);
  const start = offset + LOCAL_HEADER_LENGTH + header.readUInt16LE(26) + header.readUInt16LE(28);
  const data = await fetchRange(url, start, start + packedSize - 1);
  return method === STORED ? data : inflateRawSync(data);
}

function targetOf(name: string, folder: string): string {
  const group = /demodata\/(\w+)\//i.exec(name)?.[1].toLowerCase() ?? '';
  return join(OUT, folder, group, folder === DATABASE_FOLDER ? 'cronus.bak' : basename(name));
}

async function extract(url: string, wanted: Wanted) {
  for (const file of filesOf(await fetchDirectory(url))) {
    const folder = wanted.find(([pattern]) => pattern.test(file.name))?.[1];
    const target = folder && targetOf(file.name, folder);
    if (!target || existsSync(target)) {
      continue;
    }
    const data = await fetchFile(url, file);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, data);
    console.log(target);
  }
}

await extract(`${BASE}/platform`, PLATFORM);
await extract(`${BASE}/w1`, DATABASE);
