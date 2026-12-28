// A complete export in one file is read object by object: that must give what reading it at once gives (FMT-001, FMT-010).
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import {
  CalDocument,
  Lines,
  type ObjectDeclaration,
  type Section,
  declarations,
  decode,
  detectEncoding,
  encode,
  fileDeclarations,
  largeFileDeclarations,
  moveDown,
  pack,
  unpack,
} from '../src/index.ts';

const FOLDER = 'corpus/cal-open-library/BaseApp';
const library = readdirSync(FOLDER)
  .filter((name) => /\.txt$/i.test(name))
  .map((name) => decode(readFileSync(join(FOLDER, name)), 'cp850'))
  .join('\r\n');
const packed = (text: string) => pack(declarations(new CalDocument(text)), new Lines(text));
/** What reading in pieces finds, and what reading at once does. */
const both = (text: string, encoding: string) => {
  const bytes = encode(text, encoding) as Uint8Array;
  // A window smaller than most objects, so that every way of growing and cutting is used.
  return [
    [
      ...largeFileDeclarations({ size: bytes.length, read: (from, to) => bytes.subarray(from, to) }, undefined, {
        window: 1500,
      }),
    ],
    packed(decode(bytes, detectEncoding(bytes).encoding)),
  ];
};
const object = (id: number, body = '', name = `Größe ${id}`) =>
  `OBJECT Codeunit ${id} ${name}\r\n{\r\n  CODE\r\n  {\r\n    PROCEDURE Übung@1();\r\n    BEGIN\r\n${body}    END;\r\n\r\n    BEGIN\r\n    END.\r\n  }\r\n}\r\n`;

test('a real library in one file', () => {
  const [parts, whole] = both(library, 'cp850');
  expect(whole.length).toBeGreaterThan(50);
  expect(parts).toEqual(whole);
});
test.each(['cp850', 'windows1252', 'utf8', 'utf8bom', 'utf16le', 'utf16be'])(
  'places are those of the whole file in %s',
  (encoding) => {
    const text =
      (encoding === 'utf8bom' || encoding.startsWith('utf16') ? '\ufeff' : '') + object(1) + object(2) + object(3);
    const [parts, whole] = both(text, encoding);
    expect(parts).toEqual(whole);
    const lines = text.split('\r\n');
    const at = (place: number) => {
      const { line, character } = unpack(place);
      return lines[line].slice(character);
    };
    expect(parts.map((found) => at(found.at))).toEqual(['Größe 1', 'Größe 2', 'Größe 3']);
    expect(parts.every((found) => at(found.functions[0].at).startsWith('Übung'))).toBe(true);
  },
);
test('a file of usual size is read as the editor reads it: an object in a comment, a text or a layout is none', () => {
  const old = 'OBJECT Table 50001 Old\r\n{\r\n}\r\nOBJECT Table 50002 Older\r\n{\r\n}\r\n';
  for (const body of [`{\r\n${old}}\r\n`, `x := '\r\n${old}';\r\n`]) {
    const text = object(1, body) + object(2);
    const found = fileDeclarations(encode(text, 'cp850') as Uint8Array);
    expect(found).toEqual(packed(text));
    expect(found.filter(({ type }) => type === 'Codeunit').map(({ id }) => id)).toEqual([1, 2]);
  }
});
test.each(['\n', '\r'])('other line ends: %j', (end) => {
  const [parts, whole] = both((object(1) + object(2)).replaceAll('\r\n', end), 'cp850');
  expect(parts).toEqual(whole);
  expect(parts).toHaveLength(2);
});
test('letters that come late in a large file still tell its encoding', () => {
  const plain = Array.from({ length: 30 }, (_, i) => object(i + 1, '', 'Plain').replace('Übung', 'Run')).join('');
  for (const encoding of ['cp850', 'windows1252', 'utf8']) {
    expect(both(plain + object(99), encoding)[0].at(-1)!.name).toBe('Größe 99');
  }
});
test.each(['cp850', 'utf8bom', 'utf16le', 'utf16be'])(
  'several threads share a file in %s, and together they find what one finds',
  (encoding) => {
    const body = "      MESSAGE('x');\r\n";
    const text =
      (encoding === 'cp850' ? '' : '\ufeff') +
      Array.from({ length: 40 }, (_, i) => object(i + 1, body.repeat(i === 20 ? 9000 : (i * 7) % 11))).join('');
    const bytes = encode(text, encoding) as Uint8Array;
    const size = bytes.length;
    const read = (from: number, to: number) => bytes.subarray(from, to);
    const whole = packed(decode(bytes, detectEncoding(bytes).encoding));
    for (const threads of [2, 3, 7, 50]) {
      for (const window of [1500, 100_000, 1 << 24]) {
        const step = Math.ceil(size / threads / 4) * 4;
        const together: ObjectDeclaration[] = [];
        let lines = 0;
        for (let i = 0; i < threads; i++) {
          const section: Section = { from: i * step, to: i === threads - 1 ? size : (i + 1) * step };
          const found = [...largeFileDeclarations({ size, read }, undefined, { window, section })];
          moveDown(found, lines);
          lines += section.lines!;
          together.push(...found);
        }
        expect(together, `${threads} parts, window ${window}`).toEqual(whole);
      }
    }
  },
);
