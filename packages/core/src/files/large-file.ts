import { DEFAULT_ENCODING } from './encoding.ts';
import { CARRIAGE_RETURN, LINE_FEED, RIGHT_BRACE, SPACE, TAB } from '../text/chars.ts';
import { type Encoding, decode, detectEncoding } from './encoding.ts';
import { Lines } from '../text/lines.ts';

export type Reader = (from: number, to: number) => Uint8Array;
export interface LargeFile {
  size: number;
  read: Reader;
  /** The code page to use when the file does not show its encoding. */
  configured?: Encoding;
}
/** The objects that begin in this part of a file, so that several threads can share one. */
export interface Section {
  from: number;
  to: number;
  /** The number of lines read, counted from the first object of the section. Known at the end. */
  lines?: number;
}
export interface LargeFileOptions {
  /** How many bytes are read at once. */
  window?: number;
  /** Everything when it is missing. */
  section?: Section;
}
/** One object of a large file, with the line it begins on. */
export interface ObjectText {
  text: string;
  lines: Lines;
  line: number;
}

const DEFAULT_WINDOW = 1 << 24;
/** What stands before a header says whether it is one; no more than this is looked at. */
const BEFORE_HEADER = 1 << 16;
const OBJECT_HEADER = /^OBJECT[ \t]+\[?[ \t]*[A-Za-z]+[ \t]+\d/i;
const LONGEST_HEADER = 200;
const LETTER_J = 0x4a;
const UTF16_OR_MARKED = /^utf(?:16|8bom)/;

/**
 * The objects of a file that is too large to be read at once: a complete export can be one file of 300 MB. It is cut where an object
 * seems to begin (FMT-010): a header at column 1, after a `}` alone at column 1. Inside a comment, a text or a layout this can find
 * objects that are none, so it is only for files that no editor opens.
 */
export function* objectTexts(file: LargeFile, options: LargeFileOptions = {}): Generator<ObjectText> {
  const { size, read } = file;
  const { window = DEFAULT_WINDOW, section = { from: 0, to: size } } = options;
  const encoding = largeFileEncoding(file, window);
  const end = Math.min(size, section.to);
  let from = firstObjectStart(file, encoding, window, section) ?? end;
  let line = 0;
  let length = window;
  while (from < end) {
    const bytes = read(from, Math.min(size, from + length));
    if (!bytes.length) {
      break;
    }
    const isLast = from + bytes.length >= size;
    const cuts = [0, ...objectStarts(bytes, encoding, isLast)];
    if (isLast) {
      cuts.push(bytes.length);
    } else if (cuts.length === 1) {
      length *= 2; // an object larger than the window
      continue;
    }
    for (let i = 0; i + 1 < cuts.length && from + cuts[i] < section.to; i++) {
      const text = decode(bytes.subarray(cuts[i], cuts[i + 1]), encoding);
      const lines = new Lines(text);
      yield { text, lines, line };
      line += lines.count - 1; // every cut is the beginning of a line
    }
    from += cuts[cuts.length - 1];
    length = window;
  }
  section.lines = line;
}

/** Where the first object of a section begins; those before it belong to another section. Undefined when none does. */
function firstObjectStart(
  { size, read }: LargeFile,
  encoding: Encoding,
  window: number,
  section: Section,
): number | undefined {
  if (section.from === 0) {
    return 0;
  }
  let from = Math.max(0, section.from - BEFORE_HEADER);
  while (from < size) {
    const bytes = read(from, Math.min(size, from + window));
    const bytesEnd = from + bytes.length;
    const isLast = bytesEnd >= size;
    for (const start of objectStarts(bytes, encoding, isLast)) {
      if (from + start >= section.from) {
        return from + start;
      }
    }
    if (isLast || !bytes.length || bytesEnd >= section.to + BEFORE_HEADER) {
      return undefined;
    }
    // The windows overlap, and begin at whole letters of two bytes.
    from += Math.max(2, bytes.length - Math.min(BEFORE_HEADER, bytes.length >> 1)) & ~1;
  }
  return undefined;
}

/** Every window has its say; a single one that is no UTF-8 decides against it. */
function largeFileEncoding(file: LargeFile, window: number): Encoding {
  const { size, configured } = file;
  let best: Encoding | undefined;
  let isSure = false;
  let from = 0;
  while (from < size) {
    const bytes = readWholeLines(file, from, window);
    if (!bytes.length) {
      break;
    }
    const { encoding, ascii, certain } = detectEncoding(bytes, configured);
    if (from === 0 && UTF16_OR_MARKED.test(encoding)) {
      return encoding;
    }
    const isBetter = best === undefined || best === 'utf8' || (!isSure && certain && encoding !== 'utf8');
    if (!ascii && isBetter) {
      best = encoding;
      isSure = certain && best !== 'utf8';
    }
    from += bytes.length;
  }
  return best ?? configured ?? DEFAULT_ENCODING;
}
/** So that no letter is cut in two. */
function readWholeLines({ size, read }: LargeFile, from: number, window: number): Uint8Array {
  const bytes = read(from, Math.min(size, from + window));
  const isLast = from + bytes.length >= size;
  const end = isLast ? 0 : bytes.lastIndexOf(LINE_FEED) + 1;
  return end ? bytes.subarray(0, end) : bytes;
}

/** Reads the characters that count here: those of ASCII, in one or two bytes. */
class CharacterReader {
  readonly bytes: Uint8Array;
  /** Bytes of a character. */
  readonly width: number;
  /** Where the byte of an ASCII character stands in it. */
  readonly lowByte: number;

  constructor(bytes: Uint8Array, encoding: Encoding) {
    this.bytes = bytes;
    this.width = encoding.startsWith('utf16') ? 2 : 1;
    this.lowByte = encoding === 'utf16be' ? 1 : 0;
  }
  at(place: number): number {
    const low = this.bytes[place + this.lowByte];
    return this.width === 1 ? low : (this.bytes[place + 1 - this.lowByte] << 8) | low;
  }
  isLineEnd(place: number): boolean {
    const code = this.at(place);
    return code === LINE_FEED || code === CARRIAGE_RETURN;
  }
  /** The last character before `place` that is not space; negative if there is none. */
  skipSpaceBackwards(place: number): number {
    let at = place - this.width;
    while (at >= 0 && (this.isLineEnd(at) || this.at(at) === SPACE || this.at(at) === TAB)) {
      at -= this.width;
    }
    return at;
  }
}

/** Where objects begin, in bytes. The one at the beginning is not among them. */
function* objectStarts(bytes: Uint8Array, encoding: Encoding, isLast: boolean): Generator<number> {
  const reader = new CharacterReader(bytes, encoding);
  const { width, lowByte } = reader;
  const headerEncoding = width === 1 ? 'windows1252' : encoding;
  const placeOfJ = 'OB'.length * width + lowByte;
  // The rarest letter of OBJECT is the quickest to look for.
  for (let found = bytes.indexOf(LETTER_J); found >= 0; found = bytes.indexOf(LETTER_J, found + 1)) {
    const start = found - placeOfJ;
    const end = start + LONGEST_HEADER * width;
    const isWhole = isLast || end <= bytes.length;
    if (
      isWhole &&
      isBehindObject(reader, start) &&
      OBJECT_HEADER.test(decode(bytes.subarray(start, end), headerEncoding))
    ) {
      yield start;
    }
  }
}
/** At column 1, behind a `}` alone at column 1. */
function isBehindObject(reader: CharacterReader, start: number): boolean {
  const { width } = reader;
  if (start < width || start % width || !reader.isLineEnd(start - width)) {
    return false;
  }
  const brace = reader.skipSpaceBackwards(start);
  return brace >= 0 && reader.at(brace) === RIGHT_BRACE && (brace === 0 || reader.isLineEnd(brace - width));
}
