// FMT-003, F-WSP-2: which code page a file was written in. A wrong warning would ruin a file that was right.
import { expect, test } from 'vitest';
import { codePages } from '../src/files/codepages.ts';
import { decode, detectEncoding, encode } from '../src/index.ts';

const detect = (text: string, encoding: string) => detectEncoding(encode(text, encoding) as Uint8Array);
test.each([
  ['Größe, Österreich, für, Maß', 'cp850'],
  ['Größe, Österreich, für, Maß', 'windows1252'],
  ['Zürich – für', 'windows1252'],
  ['Almacén, artículo, año, código', 'cp850'],
  ['Almacén, artículo, año, código', 'windows1252'],
  ['Forårsmøde, Æble, Åse', 'cp850'],
  ['Forårsmøde, Æble, Åse', 'windows1252'],
  ['código, país, año, útil', 'cp850'],
  ['Référence, à payer, reçu', 'cp850'],
  ['Référence, à payer, reçu', 'windows1252'],
])('%s in %s', (text, encoding) => {
  const found = detect(text, encoding);
  if (found.certain) {
    expect(found.encoding).toBe(encoding);
  }
  expect(found.certain, 'certain').toBe(true);
});
test('letters that fit both are no proof', () => {
  expect(detect('Straße', 'cp850').certain).toBe(false);
});
test('a setting wins over the guess, but not over UTF-8', () => {
  expect(detectEncoding(encode('é', 'cp850') as Uint8Array, 'cp852')).toMatchObject({
    encoding: 'cp852',
    certain: true,
  });
  expect(detectEncoding(encode('é', 'utf8') as Uint8Array, 'cp852').encoding).toBe('utf8');
});
test('FMT-003: every byte of every code page is read as its letter, and written back', () => {
  const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
  for (const [name, upper] of Object.entries(codePages)) {
    const text = decode(bytes, name);
    expect(
      [...text].map((letter) => letter.charCodeAt(0)),
      name,
    ).toEqual([...bytes].map((byte) => (byte < 128 ? byte : upper.charCodeAt(byte - 128))));
    const known = bytes.filter((byte) => text[byte] !== '\ufffd');
    expect(encode(decode(known, name), name), name).toEqual(known);
    expect(decode(bytes.subarray(0, 128), name), 'only ASCII').toBe(String.fromCharCode(...bytes.subarray(0, 128)));
  }
});
