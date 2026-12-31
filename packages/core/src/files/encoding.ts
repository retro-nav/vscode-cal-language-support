import { codePages } from './codepages.ts';

/** Names as VS Code uses them in `files.encoding`. */
export type Encoding = 'utf8' | 'utf8bom' | 'utf16le' | 'utf16be' | string;
export interface Detected {
  encoding: Encoding;
  /** Only ASCII was found, so every code page gives the same text. */
  ascii: boolean;
  /** False when the letters fit 850 and 1252 equally well: then the result is a guess, and nobody should be warned because of it. */
  certain: boolean;
}

export const DEFAULT_ENCODING = 'cp850';
const NOT_IN_CODE_PAGE = '\ufffd';
const BYTE_ORDER_MARKS: readonly (readonly [Encoding, readonly number[]])[] = [
  ['utf8bom', [0xef, 0xbb, 0xbf]],
  ['utf16le', [0xff, 0xfe]],
  ['utf16be', [0xfe, 0xff]],
];

/** The bytes from here on are what differs between code pages. */
const UPPER_HALF = 0x80;
/** Asked for every byte of 300 MB: the engine reads a constant from memory each time, but not a number. */
const isAscii = (byte: number) => byte < 0x80;

/** An export does not say its encoding: byte order mark, then valid UTF-8, then the code page (FMT-003, OQ-01). */
export function detectEncoding(bytes: Uint8Array, configured?: string): Detected {
  const marked = BYTE_ORDER_MARKS.find(([, mark]) => mark.every((byte, i) => bytes[i] === byte));
  if (marked) {
    return { encoding: marked[0], ascii: false, certain: true };
  }
  const asciiEnd = firstOutsideAscii(bytes);
  if (asciiEnd === bytes.length) {
    return { encoding: configured ?? DEFAULT_ENCODING, ascii: true, certain: true };
  }
  if (isUtf8(bytes, asciiEnd)) {
    return { encoding: 'utf8', ascii: false, certain: true };
  }
  if (configured) {
    return { encoding: configured, ascii: false, certain: true };
  }
  const margin = plausibility(bytes, 'cp850') - plausibility(bytes, 'windows1252');
  if (margin) {
    return { encoding: margin > 0 ? 'cp850' : 'windows1252', ascii: false, certain: true };
  }
  // In 850 the usual letters lie in 0x80–0x9F; a text without any of them was more likely written in 1252.
  const hasUsualLetters = bytes.some((byte) => !isAscii(byte) && byte < 0xa0);
  return { encoding: hasUsualLetters ? 'cp850' : 'windows1252', ascii: false, certain: false };
}

/** Where the first byte outside ASCII stands, or the length. */
function firstOutsideAscii(bytes: Uint8Array): number {
  const { length } = bytes;
  let at = 0;
  while (at < length && isAscii(bytes[at])) {
    at++;
  }
  return at;
}

function isUtf8(bytes: Uint8Array, from: number): boolean {
  let expected = 0;
  for (let i = from; i < bytes.length; i++) {
    const byte = bytes[i];
    if (expected > 0) {
      if ((byte & 0xc0) !== 0x80) {
        return false;
      }
      expected--;
    } else if (!isAscii(byte)) {
      expected = bytesBehind(byte);
      if (expected === 0) {
        return false;
      }
    }
  }
  return expected === 0;
}
/** How many bytes follow this first one of a letter in UTF-8; 0 when no letter begins with it. */
function bytesBehind(first: number): number {
  if (first >= 0xc2 && first < 0xe0) {
    return 1;
  }
  if (first >= 0xe0 && first < 0xf0) {
    return 2;
  }
  return first >= 0xf0 && first < 0xf5 ? 3 : 0;
}

const Plausible = { Sign: -1, Punctuation: 0, SmallLetter: 1, Capital: 2 } as const;
function plausibleKind(char: string): number {
  if (/[–—‘’“”„…€«»°§©®²³]/.test(char)) {
    return Plausible.Punctuation;
  }
  if (/\p{Lu}/u.test(char)) {
    return Plausible.Capital;
  }
  return /\p{L}/u.test(char) && char !== 'µ' ? Plausible.SmallLetter : Plausible.Sign;
}
/** Read with the right code page, accents are letters; with the wrong one, many become signs, or capitals inside a word (OQ-01). */
function plausibility(bytes: Uint8Array, encoding: string): number {
  const kinds = Array.from(upperHalf(encoding), plausibleKind);
  let score = 0;
  for (let i = 0; i < bytes.length; i++) {
    if (isAscii(bytes[i])) {
      continue;
    }
    const kind = kinds[bytes[i] - UPPER_HALF];
    if (kind === Plausible.Capital) {
      score += isSmallAsciiLetter(bytes[i - 1]) ? -1 : 1;
    } else {
      score += kind;
    }
  }
  return score;
}
const isSmallAsciiLetter = (byte: number) => byte >= 0x61 && byte <= 0x7a;

const isLittleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

export function decode(bytes: Uint8Array, encoding: Encoding): string {
  if (encoding === 'utf8' || encoding === 'utf8bom') {
    return new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
  }
  if (encoding === 'utf16le' || encoding === 'utf16be') {
    return new TextDecoder(encoding === 'utf16le' ? 'utf-16le' : 'utf-16be', { ignoreBOM: true }).decode(bytes);
  }
  const upper = upperHalf(encoding);
  const asciiEnd = firstOutsideAscii(bytes);
  // Most objects are plain ASCII, which every code page reads alike and the platform reads fastest.
  if (asciiEnd === bytes.length) {
    return new TextDecoder('windows-1252').decode(bytes);
  }
  const units = new Uint16Array(bytes.length);
  units.set(bytes);
  for (let i = asciiEnd; i < units.length; i++) {
    if (!isAscii(units[i])) {
      units[i] = upper.charCodeAt(units[i] - UPPER_HALF);
    }
  }
  return new TextDecoder(isLittleEndian ? 'utf-16le' : 'utf-16be', { ignoreBOM: true }).decode(units);
}

/** The bytes of a text, or the characters its encoding does not have. */
export function encode(text: string, encoding: Encoding): Uint8Array | { missing: string[] } {
  if (encoding === 'utf8' || encoding === 'utf8bom') {
    return new TextEncoder().encode(text);
  }
  if (encoding === 'utf16le' || encoding === 'utf16be') {
    return encodeUtf16(text, encoding === 'utf16le');
  }
  return encodeCodePage(text, encoding);
}
function encodeUtf16(text: string, littleEndian: boolean): Uint8Array {
  const bytes = new Uint8Array(text.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < text.length; i++) {
    view.setUint16(i * 2, text.charCodeAt(i), littleEndian);
  }
  return bytes;
}
function encodeCodePage(text: string, encoding: string): Uint8Array | { missing: string[] } {
  const byteOf = bytesOfLetters(encoding);
  const bytes = new Uint8Array(text.length);
  const missing = new Set<string>();
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    const byte = isAscii(code) ? code : byteOf.get(text[i]);
    if (byte === undefined || text[i] === NOT_IN_CODE_PAGE) {
      missing.add(text[i]);
    } else {
      bytes[i] = byte;
    }
  }
  return missing.size ? { missing: [...missing] } : bytes;
}

const lettersByEncoding = new Map<string, Map<string, number>>();
/** The byte of each letter outside ASCII. */
function bytesOfLetters(encoding: string): Map<string, number> {
  let letters = lettersByEncoding.get(encoding);
  if (!letters) {
    letters = new Map([...upperHalf(encoding)].map((letter, i) => [letter, i + UPPER_HALF]));
    lettersByEncoding.set(encoding, letters);
  }
  return letters;
}
/** The letters of the bytes outside ASCII. */
function upperHalf(encoding: string): string {
  const letters = codePages[encoding];
  if (!letters) {
    throw new Error(`Unknown encoding ${encoding}`);
  }
  return letters;
}
export const knownCodePages = Object.keys(codePages);
export const knownEncodings = ['utf8', 'utf8bom', 'utf16le', 'utf16be', ...knownCodePages];

/** Behind the word `OBJECT` (FMT-010, FMT-012). */
const TYPE_AND_NUMBER =
  '[ \\t]+\\[?[ \\t]*(?:Table|Page|Report|Codeunit|Query|XMLport|MenuSuite|Form|Dataport)[ \\t]+\\d+(?:[ \\t]|\\]|\\r|\\n|$)';
const OBJECT_HEADER = new RegExp(`^\\ufeff?\\s*OBJECT${TYPE_AND_NUMBER}`, 'i');
/** With what tells a header from a note that speaks of `object table 18`: capital letters, or the brace or the mark of a merge that follows. */
const LATER_HEADER = new RegExp(`^[ \\t\\ufeff]*(OBJECT)${TYPE_AND_NUMBER}(?:[^\\r\\n]*\\s*(\\{|[<=>|]{7}))?`, 'gim');
/** Is this text file C/AL? Its first line that is not blank decides (FMT-002, FMT-010, FMT-012). */
export const looksLikeCal = (start: string) => OBJECT_HEADER.test(start);
/** An object may come behind something else, such as the mark of a merge or a note: such a file was meant to be C/AL. */
export const hasLaterObject = (start: string) =>
  [...start.matchAll(LATER_HEADER)].some(([, word, follows]) => word === 'OBJECT' || follows !== undefined);
