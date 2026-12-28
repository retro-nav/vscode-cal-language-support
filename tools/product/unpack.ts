// Unpacks the dump into one listing (.code), one metadata file (.xml) and the compiled C# (.cs) per object.
import { createReadStream, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { inflateRawSync } from 'node:zlib';

const DIR = '.cache/nav2018-product/database';
const TYPES: Record<string, string> = {
  1: 'table',
  3: 'report',
  5: 'codeunit',
  6: 'xmlport',
  7: 'menusuite',
  8: 'page',
  9: 'query',
};
const SOURCES = { 'objects.hex': ['objects/code', 'objects/xml'], 'csharp.hex': ['csharp/cs'] };
/** The first bytes of a compressed blob of NAV; behind them stands plain deflate data. */
const BLOB_MARK = 0x02457d5b;
const MARK_LENGTH = 4;

function unpack(hex: string, object: string): Buffer {
  const blob = Buffer.from(hex, 'hex');
  if (blob.readUInt32BE(0) !== BLOB_MARK) {
    throw new Error(`${object}: unknown blob format`);
  }
  return inflateRawSync(blob.subarray(MARK_LENGTH));
}

let written = 0;
for (const folder of ['objects', 'csharp']) {
  rmSync(`${DIR}/${folder}`, { recursive: true, force: true });
  mkdirSync(`${DIR}/${folder}`, { recursive: true });
}
for (const [file, targets] of Object.entries(SOURCES)) {
  for await (const line of createInterface({ input: createReadStream(`${DIR}/${file}`) })) {
    const [type, id, ...blobs] = line.trim().split('|');
    if (blobs.length !== targets.length) {
      continue;
    }
    for (const [i, hex] of blobs.entries()) {
      if (hex) {
        const [folder, extension] = targets[i].split('/');
        writeFileSync(`${DIR}/${folder}/${TYPES[type]}-${id}.${extension}`, unpack(hex, `${type} ${id}`));
        written++;
      }
    }
  }
}
console.log(`${written} files`);
