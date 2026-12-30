// What the files of a workspace declare, kept between two sessions (F-WSP-5). No source text, and never the only copy: whatever is wrong with it, it is thrown away.
import { type WriteStream, createWriteStream, promises as fs, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import { crc32 } from 'node:zlib';
import type { ObjectDeclaration } from '@cal/core';
import { Portion } from '../reading/portion.ts';
import type { Stamp } from '../reading/worker.ts';

/** What was read from a file; without objects when it is no C/AL. */
export interface Kept extends Stamp {
  objects?: ObjectDeclaration[];
}

/** Grows when the records below change. */
const FORMAT = 3;
/** Each record has its length and its checksum in front of it. */
const RECORD_HEAD = 8;
const MAX_RECORD = 1 << 28;
type Entry = [path: string, size: number, time: number, objects: ObjectDeclaration[] | null];
/** The first record says what the cache is for, then come the entries, and the last one is `null`. A long file has several entries. */
type CacheRecord = string | Entry[] | null;

/** Another build of the extension may declare other things. Undefined when the program is not there. */
function versionOf(program: string, encoding: string | undefined): string | undefined {
  try {
    const { size, mtimeMs } = statSync(program);
    return `${FORMAT} ${size} ${mtimeMs} ${encoding ?? ''}`;
  } catch {
    return undefined; // without a version the cache is neither read nor written
  }
}
/** Lets a key be answered between two records (Q-PER-4). */
const pause = () => new Promise(setImmediate);

export async function loadCache(
  file: string,
  program: string,
  encoding: string | undefined,
): Promise<Map<string, Kept>> {
  let input: fs.FileHandle | undefined;
  try {
    input = await fs.open(file, 'r');
    return await readEntries(input, versionOf(program, encoding));
  } catch {
    return new Map(); // missing or damaged: then all files are read
  } finally {
    await input?.close().catch(() => {}); // it was only read, so nothing can be lost
  }
}

async function readEntries(input: fs.FileHandle, version: string | undefined): Promise<Map<string, Kept>> {
  const kept = new Map<string, Kept>();
  const all = records(input);
  const first = await all.next();
  if (first.done) {
    return kept;
  }
  if (!version || first.value !== version) {
    throw new Error('the cache belongs to another build or code page');
  }
  for await (const entries of all) {
    if (typeof entries === 'string') {
      throw new Error('the cache has a second version');
    }
    for (const entry of entries) {
      addEntry(kept, entry);
    }
    await pause();
  }
  return kept;
}

function addEntry(kept: Map<string, Kept>, [path, size, time, objects]: Entry) {
  const before = kept.get(path);
  if (!before?.objects || !objects) {
    kept.set(path, { size, time, objects: objects ?? undefined });
    return;
  }
  for (const object of objects) {
    before.objects.push(object);
  }
}

/** All records but the last, which says that the cache is complete. */
async function* records(input: fs.FileHandle): AsyncGenerator<Exclude<CacheRecord, null>, void> {
  let at = 0;
  for (;;) {
    const head = await readExactly(input, at, Buffer.alloc(RECORD_HEAD));
    const length = head.readUInt32LE(0);
    if (length > MAX_RECORD) {
      throw new Error('a record of the cache is too long');
    }
    const bytes = await readExactly(input, at + RECORD_HEAD, Buffer.allocUnsafeSlow(length));
    if (crc32(bytes) !== head.readUInt32LE(4)) {
      throw new Error('a record of the cache is damaged');
    }
    const record = deserialize(bytes) as CacheRecord;
    if (record === null) {
      return;
    }
    yield record;
    at += RECORD_HEAD + length;
  }
}

async function readExactly(input: fs.FileHandle, at: number, into: Buffer): Promise<Buffer> {
  const { bytesRead } = await input.read(into, 0, into.length, at);
  if (bytesRead !== into.length) {
    throw new Error('the cache is cut off');
  }
  return into;
}

/** Written beside the old one, which it replaces when it is complete. In pieces, so that no key waits for it (Q-PER-4). */
export async function saveCache(
  file: string,
  program: string,
  encoding: string | undefined,
  all: Iterable<[string, Kept]>,
): Promise<void> {
  const version = versionOf(program, encoding);
  if (!version) {
    return;
  }
  const unfinished = `${file}.new`;
  await fs.mkdir(dirname(file), { recursive: true });
  const writer = new RecordWriter(unfinished);
  await writer.write(version);
  for (const entries of portionsOf(all)) {
    await writer.write(entries);
  }
  await writer.write(null);
  await writer.close();
  await fs.rename(unfinished, file);
}

class RecordWriter {
  private readonly out: WriteStream;
  private readonly failed: Promise<never>;

  constructor(path: string) {
    this.out = createWriteStream(path);
    this.failed = new Promise((_, reject) => {
      this.out.on('error', reject);
    });
    this.failed.catch(() => {}); // it may fail while nobody waits; the next wait reports it
  }
  async write(record: CacheRecord) {
    const bytes = serialize(record);
    const head = Buffer.alloc(RECORD_HEAD);
    head.writeUInt32LE(bytes.length, 0);
    head.writeUInt32LE(crc32(bytes), 4);
    this.out.write(head);
    if (!this.out.write(bytes)) {
      await this.unlessFailed((done) => this.out.once('drain', done));
    }
    await pause();
  }
  async close() {
    await this.unlessFailed((done) => this.out.end(done));
  }
  private unlessFailed(wait: (done: () => void) => void): Promise<void> {
    return Promise.race([new Promise<void>(wait), this.failed]);
  }
}

function* portionsOf(all: Iterable<[string, Kept]>): Generator<Entry[]> {
  const portion = new Portion<Entry>();
  for (const [path, kept] of all) {
    yield* fill(portion, path, kept);
  }
  if (!portion.isEmpty) {
    yield portion.take();
  }
}

/** Adds what is kept of one file, and gives back each portion that gets full. */
function* fill(portion: Portion<Entry>, path: string, { size, time, objects }: Kept): Generator<Entry[]> {
  let part: ObjectDeclaration[] = [];
  for (const object of objects ?? []) {
    part.push(object);
    portion.weigh(object);
    if (portion.isFull) {
      portion.add([path, size, time, part]);
      yield portion.take();
      part = [];
    }
  }
  if (part.length || !objects?.length) {
    portion.add([path, size, time, objects ? part : null]);
  }
  portion.weighFile();
  if (portion.isFull) {
    yield portion.take();
  }
}
