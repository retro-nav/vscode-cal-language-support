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

/** An export does not say its encoding: byte order mark, then valid UTF-8, then the code page (FMT-003, OQ-01). */
export function detectEncoding(bytes: Uint8Array, configured?: string): Detected {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { encoding: 'utf8bom', ascii: false, certain: true };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { encoding: 'utf16le', ascii: false, certain: true };
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { encoding: 'utf16be', ascii: false, certain: true };
  }
  let high = false;
  let low = false;
  let utf8 = true;
  let follow = 0;
  for (let i = firstHigh(bytes); i < bytes.length; i++) {
    const b = bytes[i];
    if (b >= 0x80) {
      high = true;
      if (b < 0xa0) {
        low = true;
      }
    }
    if (!utf8) {
      continue;
    }
    if (follow > 0) {
      if ((b & 0xc0) === 0x80) {
        follow--;
      } else {
        utf8 = false;
      }
    } else if (b >= 0x80) {
      if (b >= 0xc2 && b < 0xe0) {
        follow = 1;
      } else if (b >= 0xe0 && b < 0xf0) {
        follow = 2;
      } else if (b >= 0xf0 && b < 0xf5) {
        follow = 3;
      } else {
        utf8 = false;
      }
    }
  }
  if (!high) {
    return { encoding: configured ?? 'cp850', ascii: true, certain: true };
  }
  if (utf8 && follow === 0) {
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
  return { encoding: low ? 'cp850' : 'windows1252', ascii: false, certain: false };
}

/** Read with the right code page, accents are letters; with the wrong one, many become signs, or capitals inside a word (OQ-01). */
function plausibility(bytes: Uint8Array, encoding: string): number {
  const upper = page(encoding);
  const kind = Array.from(upper, (c) =>
    /[–—‘’“”„…€«»°§©®²³]/.test(c) ? 0 : /\p{Lu}/u.test(c) ? 2 : /\p{L}/u.test(c) && c !== 'µ' ? 1 : -1,
  );
  let score = 0;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] < 0x80) {
      continue;
    }
    const k = kind[bytes[i] - 0x80];
    const before = bytes[i - 1];
    score += k === 2 ? (before >= 0x61 && before <= 0x7a ? -1 : 1) : k;
  }
  return score;
}

const reverse = new Map<string, Map<string, number>>();

export function decode(bytes: Uint8Array, encoding: Encoding): string {
  if (encoding === 'utf8' || encoding === 'utf8bom') {
    return new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
  }
  if (encoding === 'utf16le' || encoding === 'utf16be') {
    return new TextDecoder(encoding === 'utf16le' ? 'utf-16le' : 'utf-16be', { ignoreBOM: true }).decode(bytes);
  }
  const upper = page(encoding);
  const from = firstHigh(bytes);
  // Most objects are plain ASCII, which every code page reads alike and the platform reads fastest.
  if (from === bytes.length) {
    return new TextDecoder('windows-1252').decode(bytes);
  }
  const units = new Uint16Array(bytes.length);
  units.set(bytes);
  for (let i = from; i < units.length; i++) {
    if (units[i] >= 128) {
      units[i] = upper.charCodeAt(units[i] - 128);
    }
  }
  return new TextDecoder(LITTLE ? 'utf-16le' : 'utf-16be', { ignoreBOM: true }).decode(units);
}
const LITTLE = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
/** Where the first byte outside ASCII stands, or the length. */
function firstHigh(bytes: Uint8Array): number {
  let i = 0;
  while (i < bytes.length && bytes[i] < 0x80) {
    i++;
  }
  return i;
}

/** The bytes of a text, or the characters its encoding does not have. */
export function encode(text: string, encoding: Encoding): Uint8Array | { missing: string[] } {
  if (encoding === 'utf8' || encoding === 'utf8bom') {
    return new TextEncoder().encode(text);
  }
  if (encoding === 'utf16le' || encoding === 'utf16be') {
    const out = new Uint8Array(text.length * 2);
    const view = new DataView(out.buffer);
    for (let i = 0; i < text.length; i++) {
      view.setUint16(i * 2, text.charCodeAt(i), encoding === 'utf16le');
    }
    return out;
  }
  let map = reverse.get(encoding);
  if (!map) {
    reverse.set(encoding, (map = new Map([...page(encoding)].map((c, i) => [c, i + 128]))));
  }
  const out = new Uint8Array(text.length);
  const missing = new Set<string>();
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    const b = c < 128 ? c : map.get(text[i]);
    if (b === undefined || text[i] === '\ufffd') {
      missing.add(text[i]);
    } else {
      out[i] = b;
    }
  }
  return missing.size ? { missing: [...missing] } : out;
}

function page(encoding: string): string {
  const upper = codePages[encoding];
  if (!upper) {
    throw new Error(`Unknown encoding ${encoding}`);
  }
  return upper;
}
export const knownEncodings = ['utf8', 'utf8bom', 'utf16le', 'utf16be', ...Object.keys(codePages)];

/** Is this text file C/AL? Its first line that is not blank decides (FMT-002, FMT-010, FMT-012). */
export const looksLikeCal = (start: string) =>
  /^\ufeff?\s*OBJECT[ \t]+\[?[ \t]*(?:Table|Page|Report|Codeunit|Query|XMLport|MenuSuite|Form|Dataport)[ \t]+\d+(?:[ \t]|\]|\r|\n|$)/i.test(
    start,
  );
