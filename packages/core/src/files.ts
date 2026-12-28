import { type ObjectDeclaration, Names, declarations, pack } from './declarations.ts';
import { CalDocument } from './document.ts';
import { type Encoding, decode, detectEncoding } from './encoding.ts';
import { Lines } from './lines.ts';

const HEADER = /^OBJECT[ \t]+\[?[ \t]*[A-Za-z]+[ \t]+\d/i;
const HEADER_LENGTH = 200;
const NL = 10;
const CR = 13;
const J = 74;
const BRACE = 125;

/** What a file declares, with places that need no text. */
export function fileDeclarations(bytes: Uint8Array, configured?: Encoding, names = new Names()): ObjectDeclaration[] {
  const text = decode(bytes, detectEncoding(bytes, configured).encoding);
  return pack(declarations(CalDocument.declarations(text), names), new Lines(text));
}

/**
 * The same for a file that is too large to be read at once: a complete export can be one file of 300 MB. It is cut where an object seems to
 * begin (FMT-010): a header at column 1, after a `}` alone at column 1. Inside a comment, a text or a layout this can find objects that are
 * none, so it is only for files that no editor opens. Places are those in the whole file.
 */
export function* largeDeclarations(
  size: number,
  read: Reader,
  configured?: Encoding,
  names = new Names(),
  window = 1 << 24,
  section?: Section,
): Generator<ObjectDeclaration> {
  for (const { text, lines, line } of largeTexts(size, read, configured, window, section)) {
    yield* pack(declarations(CalDocument.declarations(text), names), lines, line);
  }
}
/** The objects that begin in this part of a file, so that several threads can share one. Lines are counted from the first of them; `lines` is their number. */
export interface Section {
  from: number;
  to: number;
  lines?: number;
}
/** What stands before a header says whether it is one; no more than this is looked at. */
const BEFORE = 1 << 16;
type Reader = (from: number, to: number) => Uint8Array;
/** The objects of such a file, each with the line it begins on. */
export function* largeTexts(
  size: number,
  read: Reader,
  configured?: Encoding,
  window = 1 << 24,
  section: Section = { from: 0, to: size },
): Generator<{ text: string; lines: Lines; line: number }> {
  const encoding = encodingOf(size, read, configured, window);
  let from = Math.max(0, section.from - BEFORE);
  let line = 0;
  let length = window;
  let begun = section.from === 0;
  while (from < size) {
    const bytes = read(from, Math.min(size, from + length));
    const last = from + bytes.length >= size;
    if (!bytes.length) {
      break;
    }
    let cuts = [0, ...starts(bytes, encoding, last)];
    if (!begun) {
      // the first object of this section; those before it belong to another
      cuts = cuts.filter((c) => c > 0 && from + c >= section.from);
      if (!cuts.length) {
        if (last || from + bytes.length >= section.to + BEFORE) {
          break;
        }
        from += Math.max(2, bytes.length - Math.min(BEFORE, bytes.length >> 1)) & ~1;
        continue;
      }
      if (from + cuts[0] >= section.to) {
        break;
      }
      begun = true;
      if (cuts[0]) {
        from += cuts[0];
        continue;
      }
    }
    if (last) {
      cuts.push(bytes.length);
    } else if (cuts.length === 1) {
      length *= 2;
      continue;
    } // an object larger than the window
    for (let i = 0; i + 1 < cuts.length; i++) {
      if (from + cuts[i] >= section.to) {
        section.lines = line;
        return;
      }
      const text = decode(bytes.subarray(cuts[i], cuts[i + 1]), encoding);
      const lines = new Lines(text);
      yield { text, lines, line };
      line += lines.count - 1; // every cut is the beginning of a line
    }
    from += cuts[cuts.length - 1];
    length = window;
    if (from >= section.to) {
      break;
    }
  }
  section.lines = line;
}

/** Every window has its say; a single one that is no UTF-8 decides against it. */
function encodingOf(size: number, read: Reader, configured: Encoding | undefined, window: number): Encoding {
  let best: Encoding | undefined;
  let sure = false;
  for (let from = 0; from < size; ) {
    let bytes = read(from, Math.min(size, from + window));
    if (!bytes.length) {
      break;
    }
    if (from + bytes.length < size) {
      const end = bytes.lastIndexOf(NL) + 1;
      if (end) {
        bytes = bytes.subarray(0, end);
      }
    } // no letter is cut in two
    const found = detectEncoding(bytes, configured);
    if (from === 0 && /^utf(?:16|8bom)/.test(found.encoding)) {
      return found.encoding;
    }
    if (
      !found.ascii &&
      (best === undefined || best === 'utf8' || (!sure && found.certain && found.encoding !== 'utf8'))
    ) {
      best = found.encoding;
      sure = found.certain && best !== 'utf8';
    }
    from += bytes.length;
  }
  return best ?? configured ?? 'cp850';
}

function* starts(bytes: Uint8Array, encoding: Encoding, last: boolean): Generator<number> {
  const wide = encoding.startsWith('utf16') ? 2 : 1;
  const high = encoding === 'utf16le' ? 1 : 0;
  const unit = (i: number) => (wide === 1 ? bytes[i] : (bytes[i + high] << 8) | bytes[i + 1 - high]);
  // The rarest letter of OBJECT is the quickest to look for.
  for (let j = bytes.indexOf(J); j >= 0; j = bytes.indexOf(J, j + 1)) {
    const at = j - (wide === 2 && high === 0 ? 1 : 0) - 2 * wide;
    const end = at + HEADER_LENGTH * wide;
    if (at < wide || at % wide || (unit(at - wide) !== NL && unit(at - wide) !== CR) || (!last && end > bytes.length)) {
      continue;
    }
    let before = at - wide;
    while (before >= 0 && (unit(before) === NL || unit(before) === CR || unit(before) === 32 || unit(before) === 9)) {
      before -= wide;
    }
    if (
      before < 0 ||
      unit(before) !== BRACE ||
      (before > 0 && unit(before - wide) !== NL && unit(before - wide) !== CR)
    ) {
      continue;
    }
    if (HEADER.test(decode(bytes.subarray(at, end), wide === 1 ? 'windows1252' : encoding))) {
      yield at;
    }
  }
}
