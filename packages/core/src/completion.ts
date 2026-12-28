import { Binder, type Offer, type Workspace } from './binder.ts';
import { isDigit, isEol, isNamePart, isNameStart } from './chars.ts';
import type { CalDocument } from './document.ts';
import { K } from './kinds.ts';
import { Lexer, reservedWords } from './lexer.ts';
import type { Meanings } from './meanings.ts';
import { Parser } from './structure.ts';

/** What could stand at the cursor (F-CMP-1 to 4), and the part of the text that it replaces. */
export interface Completion extends Offer {
  start: number;
  end: number;
  /** What is typed so far, without its quote. */
  typed: string;
  /** A quote was typed, so words of the language are not meant. */
  quoted: boolean;
  /** Reserved words that may follow. */
  words: string[];
  /** A statement can begin here. */
  statement: boolean;
}

/** C/SIDE writes quotes around these too (LEX-010). */
const QUOTED = new Set(['BREAK', 'FUNCTION', 'SECURITYFILTERING']);
const reserved = new Set(reservedWords);
/** A name as it is written in code. Letters outside a–z get quotes, because nobody has shown that they need none (LEX-005). */
export function inCode(name: string): string {
  const word = name.toUpperCase();
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !reserved.has(word) && !QUOTED.has(word) ? name : `"${name}"`;
}

/** Where the word at the cursor begins and ends. Undefined where none can be written: behind a closed name, in a text, in a number. */
export function wordAt(text: string, offset: number): { start: number; end: number; quoted: boolean } | undefined {
  let from = offset;
  while (from > 0 && !isEol(text.charCodeAt(from - 1))) {
    from--;
  }
  // Texts and names end on their line (LEX-002, LEX-032).
  let open = '';
  let at = from;
  for (let i = from; i < offset; i++) {
    const c = text[i];
    if (open) {
      if (c === (open === '{' ? '}' : open)) {
        open = '';
        if (c === '"' && i + 1 === offset) {
          return undefined;
        }
      }
    } else if (c === '"' || c === "'" || c === '{') {
      open = c;
      at = i;
    } else if (c === '/' && text[i + 1] === '/') {
      return undefined;
    }
  }
  if (open === '"') {
    // The name goes on to its quote, unless that one opens another name.
    let end = offset;
    let quotes = 0;
    let first = -1;
    let string = false;
    for (; end < text.length && !isEol(text.charCodeAt(end)); end++) {
      if (quotes % 2 && !string && (text[end] === '{' || text.startsWith('//', end))) {
        break; // a comment behind the name
      } else if (text[end] === "'") {
        string = !string;
      } else if (text[end] === '"' && !string) {
        if (!quotes++) {
          first = end;
        }
      }
    }
    return { start: at, end: quotes % 2 ? first + 1 : offset, quoted: true };
  }
  if (open) {
    return undefined;
  }
  let start = offset;
  while (start > from && isNamePart(text.charCodeAt(start - 1))) {
    start--;
  }
  if (start < offset && !isNameStart(text.charCodeAt(start))) {
    return undefined;
  }
  let end = offset;
  while (end < text.length && isNamePart(text.charCodeAt(end))) {
    end++;
  }
  return start === offset && isDigit(text.charCodeAt(offset)) ? undefined : { start, end, quoted: false };
}

/** Tokens that end a value: only an operator or a word of the language can follow. */
const ENDS = new Set<number>([K.RParen, K.RBracket, K.True, K.False, K.End, K.Exit]);
const endsValue = (kind: number) => (kind >= K.Ident && kind <= K.String) || ENDS.has(kind);
const BETWEEN = ['AND', 'DIV', 'DO', 'DOWNTO', 'ELSE', 'END', 'IN', 'MOD', 'OF', 'OR', 'THEN', 'TO', 'UNTIL', 'XOR'];
const BEFORE = [
  'ASSERTERROR',
  'BEGIN',
  'CASE',
  'ELSE',
  'END',
  'EXIT',
  'FALSE',
  'FOR',
  'FOREACH',
  'IF',
  'NOT',
  'REPEAT',
  'TRUE',
  'UNTIL',
  'WHILE',
  'WITH',
];

/**
 * Only the text before the cursor decides, so that nothing behind it can disturb what is being written.
 * That part is read with a word in place of the name, and the same function as everywhere says what the word could be.
 */
export function completion(
  doc: CalDocument,
  meanings: Meanings,
  workspace: Workspace,
  offset: number,
): Completion | undefined {
  const word = wordAt(doc.text, offset);
  const code = word && meanings.codeAt(offset);
  if (!word || !code || word.start < code.place.start) {
    return undefined;
  }
  const from = code.place.start;
  const text = `${doc.text.slice(from, word.start)}x`;
  const wanted = text.length - 1;
  const lexer = new Lexer(text);
  let before: number = K.EOF;
  let last: number = K.EOF;
  let at = -1;
  let end = 0;
  let sameLine = false;
  for (lexer.start(); lexer.t !== K.EOF; lexer.scan()) {
    before = last;
    last = lexer.t;
    at = lexer.ts;
    sameLine = !/[\r\n]/.test(text.slice(end, at));
    end = lexer.te;
  }
  if (last !== K.Ident || at !== wanted) {
    return undefined; // in a comment
  }
  const found = {
    start: word.start,
    end: word.end,
    quoted: word.quoted,
    typed: doc.text.slice(word.start + (word.quoted ? 1 : 0), offset),
  };
  const block = code.place.node.kind === K.Block;
  const words = (list: string[]) => (word.quoted ? [] : block ? list : list.filter((w) => VALUES.has(w)));
  // On the next line a new statement may begin, although its ';' is missing.
  const follows = endsValue(before);
  if (follows && sameLine) {
    return { ...found, after: 'nothing', names: [], words: words(BETWEEN), statement: false };
  }
  const binder = new Binder(workspace, text, code.scope);
  binder.wanted = wanted;
  binder.code({ node: new Parser(text).fragment(code.place.node.kind), start: 0 });
  const { offer } = binder;
  // Behind a dot that could not be read, nothing is known.
  if (!offer || (offer.after === 'nothing' && (before === K.Dot || before === K.ColonColon))) {
    return undefined;
  }
  return {
    ...found,
    ...offer,
    statement: block && offer.after === 'nothing' && !word.quoted && (follows || STARTS.has(before)),
    names: word.quoted ? offer.names.filter((n) => n.meaning.is !== 'word') : offer.names,
    words:
      offer.after === 'nothing'
        ? words(follows ? [...BEFORE, ...BETWEEN.filter((w) => !BEFORE.includes(w))] : BEFORE)
        : [],
  };
}
const STARTS = new Set<number>([K.Semicolon, K.Begin, K.Then, K.Else, K.Do, K.Repeat, K.Colon]);
const VALUES = new Set(['AND', 'DIV', 'IN', 'MOD', 'OR', 'XOR', 'NOT', 'TRUE', 'FALSE']);
