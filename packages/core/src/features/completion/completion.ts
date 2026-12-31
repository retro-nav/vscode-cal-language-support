import { Binder } from '../../meaning/binding/binder.ts';
import { type WordRange, wordAt } from './code-names.ts';
import type { CalDocument } from '../../document/document.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import { Lexer } from '../../syntax/lexer.ts';
import type { Meanings } from '../../meaning/meanings.ts';
import { Parser } from '../../parser/structure.ts';
import type { Offer, Workspace } from '../../meaning/binding/binding.ts';

export { wordAt } from './code-names.ts';
export { asWrittenInCode } from '../../declarations/names.ts';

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

const VALUE_ENDS = new Set<number>([
  SyntaxKind.RParen,
  SyntaxKind.RBracket,
  SyntaxKind.True,
  SyntaxKind.False,
  SyntaxKind.End,
  SyntaxKind.Exit,
]);
/** Behind the end of a value only an operator or a word of the language can follow. */
const endsValue = (kind: number) => (kind >= SyntaxKind.Ident && kind <= SyntaxKind.String) || VALUE_ENDS.has(kind);
const STATEMENT_STARTS = new Set<number>([
  SyntaxKind.Semicolon,
  SyntaxKind.Begin,
  SyntaxKind.Then,
  SyntaxKind.Else,
  SyntaxKind.Do,
  SyntaxKind.Repeat,
  SyntaxKind.Colon,
]);

const WORDS_BEHIND_VALUE = [
  'AND',
  'DIV',
  'DO',
  'DOWNTO',
  'ELSE',
  'END',
  'IN',
  'MOD',
  'OF',
  'OR',
  'THEN',
  'TO',
  'UNTIL',
  'XOR',
];
const WORDS_BEFORE_VALUE = [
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
const ALL_WORDS = [...WORDS_BEFORE_VALUE, ...WORDS_BEHIND_VALUE.filter((word) => !WORDS_BEFORE_VALUE.includes(word))];
const EXPRESSION_WORDS = new Set(['AND', 'DIV', 'IN', 'MOD', 'OR', 'XOR', 'NOT', 'TRUE', 'FALSE']);

/** The last token of a text, and the one before it. */
interface LastTokens {
  before: number;
  kind: number;
  start: number;
  /** Both stand on one line. */
  sameLine: boolean;
}
function lastTokens(text: string): LastTokens {
  const lexer = new Lexer(text);
  const last: LastTokens = { before: SyntaxKind.EOF, kind: SyntaxKind.EOF, start: -1, sameLine: false };
  let end = 0;
  for (lexer.start(); lexer.kind !== SyntaxKind.EOF; lexer.scan()) {
    last.before = last.kind;
    last.kind = lexer.kind;
    last.start = lexer.tokenStart;
    last.sameLine = !/[\r\n]/.test(text.slice(end, lexer.tokenStart));
    end = lexer.tokenEnd;
  }
  return last;
}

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
  const text = `${doc.text.slice(code.place.start, word.start)}x`;
  const wanted = text.length - 1;
  const last = lastTokens(text);
  const isInComment = last.kind !== SyntaxKind.Ident || last.start !== wanted;
  if (isInComment) {
    return undefined;
  }
  const isBlock = code.place.node.kind === SyntaxKind.Block;
  const found = { ...word, typed: doc.text.slice(word.start + (word.quoted ? 1 : 0), offset) };
  // On the next line a new statement may begin, although its ';' is missing.
  if (endsValue(last.before) && last.sameLine) {
    const words = wordsHere(WORDS_BEHIND_VALUE, word, isBlock);
    return { ...found, after: 'nothing', names: [], words, statement: false };
  }
  const binder = new Binder(workspace, text, code.scope);
  binder.wanted = wanted;
  binder.code({ node: new Parser(text).fragment(code.place.node.kind), start: 0 });
  return binder.offer && namesAndWords(found, binder.offer, last.before, isBlock);
}

type TypedWord = WordRange & { typed: string };

function namesAndWords(word: TypedWord, offer: Offer, before: number, isBlock: boolean): Completion | undefined {
  const names = word.quoted ? offer.names.filter((name) => name.meaning.is !== 'word') : offer.names;
  if (offer.after !== 'nothing') {
    return { ...word, ...offer, names, words: [], statement: false };
  }
  const isBehindUnreadable = before === SyntaxKind.Dot || before === SyntaxKind.ColonColon;
  if (isBehindUnreadable) {
    return undefined;
  }
  const followsValue = endsValue(before);
  return {
    ...word,
    ...offer,
    names,
    words: wordsHere(followsValue ? ALL_WORDS : WORDS_BEFORE_VALUE, word, isBlock),
    statement: isBlock && !word.quoted && (followsValue || STATEMENT_STARTS.has(before)),
  };
}

function wordsHere(words: string[], { quoted }: WordRange, isBlock: boolean): string[] {
  if (quoted) {
    return [];
  }
  return isBlock ? words : words.filter((word) => EXPRESSION_WORDS.has(word));
}
