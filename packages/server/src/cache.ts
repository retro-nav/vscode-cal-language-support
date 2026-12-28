// What the files of a workspace declare, kept between two sessions (F-WSP-5). No source text, and never the only copy: whatever is wrong with it, it is thrown away.
import { createWriteStream, promises as fs, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import { crc32 } from 'node:zlib';
import type { ObjectDeclaration } from '@cal/core';
import type { Stamp } from './worker.ts';

/** What was read from a file; without objects when it is no C/AL. */
export interface Kept extends Stamp {
  objects?: ObjectDeclaration[];
}
/** A record of the file: its length, its checksum, and `v8` data. The first says what the cache is for, the last is `null`. */
type Entry = [path: string, size: number, time: number, objects: ObjectDeclaration[] | null];
const HEAD = 8;
const PORTION = 2000;
const MOST_BYTES = 1 << 28;

/** Another build of the extension may declare other things. */
const build = (program: string, encoding: string | undefined) => {
  try {
    const s = statSync(program);
    return `2 ${s.size} ${s.mtimeMs} ${encoding ?? ''}`;
  } catch {
    return '';
  }
};
const pause = () => new Promise(setImmediate);

export async function load(file: string, program: string, encoding: string | undefined): Promise<Map<string, Kept>> {
  const found = new Map<string, Kept>();
  const none = new Map<string, Kept>();
  let input: fs.FileHandle | undefined;
  try {
    input = await fs.open(file, 'r');
    const head = Buffer.alloc(HEAD);
    for (let at = 0, first = true; ; first = false) {
      if ((await input.read(head, 0, HEAD, at)).bytesRead !== HEAD) {
        return none;
      }
      const length = head.readUInt32LE(0);
      if (length > MOST_BYTES) {
        return none;
      }
      const bytes = Buffer.allocUnsafeSlow(length);
      if (
        (await input.read(bytes, 0, length, at + HEAD)).bytesRead !== length ||
        crc32(bytes) !== head.readUInt32LE(4)
      ) {
        return none;
      }
      at += HEAD + length;
      const data = deserialize(bytes) as string | Entry[] | null;
      if (data === null) {
        return found;
      }
      if (first) {
        if (!data || data !== build(program, encoding)) {
          return none;
        }
        continue;
      }
      for (const [path, size, time, objects] of data as Entry[]) {
        const before = found.get(path);
        if (before?.objects && objects) {
          for (const o of objects) {
            before.objects.push(o);
          }
        } else {
          found.set(path, { size, time, objects: objects ?? undefined });
        }
      }
      await pause();
    }
  } catch {
    return none;
  } finally {
    await input?.close().catch(() => {});
  }
}

/** Written beside the old one, which it replaces when it is complete. In pieces, so that no key waits for it (Q-PER-4). */
export async function save(
  file: string,
  program: string,
  encoding: string | undefined,
  all: Iterable<[string, Kept]>,
): Promise<void> {
  const fresh = `${file}.new`;
  const version = build(program, encoding);
  if (!version) {
    return;
  }
  await fs.mkdir(dirname(file), { recursive: true });
  const out = createWriteStream(fresh);
  const failed = new Promise<never>((_, no) => {
    out.on('error', no);
  });
  failed.catch(() => {});
  const write = async (data: string | Entry[] | null) => {
    const bytes = serialize(data);
    const head = Buffer.alloc(HEAD);
    head.writeUInt32LE(bytes.length, 0);
    head.writeUInt32LE(crc32(bytes), 4);
    out.write(head);
    if (!out.write(bytes)) {
      await Promise.race([
        new Promise<void>((next) => {
          out.once('drain', () => next());
        }),
        failed,
      ]);
    }
    await pause();
  };
  await write(version);
  let entries: Entry[] = [];
  let weight = 0;
  for (const [path, { size, time, objects }] of all) {
    let some: ObjectDeclaration[] = [];
    for (const o of objects ?? []) {
      some.push(o);
      if ((weight += 1 + o.fields.length + o.functions.length + o.columns.length) > PORTION) {
        entries.push([path, size, time, some]);
        await write(entries);
        entries = [];
        some = [];
        weight = 0;
      }
    }
    if (some.length || !objects?.length) {
      entries.push([path, size, time, objects ? some : null]);
    }
    if (++weight > PORTION) {
      await write(entries);
      entries = [];
      weight = 0;
    }
  }
  if (entries.length) {
    await write(entries);
  }
  await write(null);
  await Promise.race([
    new Promise<void>((done) => {
      out.end(done);
    }),
    failed,
  ]);
  await fs.rename(fresh, file);
}
