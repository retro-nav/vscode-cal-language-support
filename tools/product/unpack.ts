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
let n = 0;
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
    blobs.forEach((hex, i) => {
      if (!hex) {
        return;
      }
      const blob = Buffer.from(hex, 'hex');
      if (blob.readUInt32BE(0) !== 0x02457d5b) {
        throw new Error(`${type} ${id}: unknown blob format`);
      }
      const [folder, extension] = targets[i].split('/');
      writeFileSync(`${DIR}/${folder}/${TYPES[type]}-${id}.${extension}`, inflateRawSync(blob.subarray(4)));
      n++;
    });
  }
}
console.log(`${n} files`);
