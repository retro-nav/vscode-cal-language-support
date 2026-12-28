import { Builder } from './builder.ts';
import {
  DIGIT_ZERO,
  DOT,
  DOUBLE_QUOTE,
  COMMA,
  LEFT_BRACE,
  SEMICOLON,
  SINGLE_QUOTE,
  SLASH,
  isBlank,
  isDigit,
  isEol,
  isNamePart,
  isNameStart,
  isSpace,
  skipSpace,
  startsLine,
} from '../text/chars.ts';
import { CommentReader, isNumberedEntry } from './comments.ts';
import { SyntaxKind } from './kinds.ts';
import { hashNext, wordKind } from './reserved-words.ts';
import { doubleSignKind, signKind } from './signs.ts';

export { reservedWords } from './reserved-words.ts';

const LOWER_CASE_BIT = 0x20;
const LETTER_D = 0x64;
const LETTER_L = 0x6c;
const LETTER_T = 0x74;
const LETTER_X = 0x78;
/** A problem names no more than this of the text it is about. */
const LONGEST_DETAIL = 40;

/**
 * The lexer for code. It holds one token ahead: `t` from `ts` to `te`, with the trivia before it pending.
 * Section and property decide where code begins and ends (FMT-021); `limit` is that end.
 */
export class Lexer extends Builder {
  /** The kind of the current token. */
  kind: number = SyntaxKind.EOF;
  /** Where the current token starts. */
  tokenStart = 0;
  /** Where the current token ends. */
  tokenEnd = 0;
  limit: number;
  /** The token is a text or name without its closing quote. */
  private unclosed = false;
  /** Where the last problem was reported: one mistake gives one error. */
  protected lastProblem = -1;
  /** An unclosed comment stands before the token. What is missing there was already reported. */
  protected behindUnclosedComment = false;
  /** The code belongs to a property, so a following property or entry ends it. */
  protected inProperty = false;
  /** Trivia before the token: kind, end, kind, end … */
  private pending: number[] = [];
  /** Tokens are only looked at, and will be read again. */
  private peeking = false;
  private readonly comments: CommentReader;

  constructor(text: string, pos = 0) {
    super(text, pos);
    this.limit = text.length;
    this.comments = new CommentReader(text, this.farSearches);
  }

  /** Starts reading code at `pos`. */
  start() {
    this.behindUnclosedComment = false;
    this.lastProblem = -1;
    this.tokenEnd = this.pos;
    this.scan();
  }
  /** Ends reading code at `pos`: until the next start there is no token and nothing is pending. */
  protected stop() {
    this.behindUnclosedComment = false;
    this.lastProblem = -1;
    this.pending.length = 0;
    this.unclosed = false;
    this.endAt(this.pos);
  }

  scan() {
    this.pending.length = 0;
    this.unclosed = false;
    if (!this.scanTrivia()) {
      return;
    }
    const { text, tokenStart } = this;
    const code = text.charCodeAt(tokenStart);
    if (isNameStart(code)) {
      this.scanWord();
    } else if (isDigit(code)) {
      this.scanNumber();
    } else if (code === SINGLE_QUOTE) {
      this.scanQuoted(SyntaxKind.String, code);
    } else if (code === DOUBLE_QUOTE) {
      this.scanQuoted(SyntaxKind.QuotedIdent, code);
    } else {
      this.scanSign(code);
    }
  }

  /** Reads up to the next token. False at the end of the code. */
  private scanTrivia(): boolean {
    const { text, limit, pending } = this;
    let at = this.tokenEnd;
    while (at < limit) {
      const code = text.charCodeAt(at);
      if (isSpace(code)) {
        at = skipSpace(text, at + 1, limit);
        pending.push(SyntaxKind.Whitespace, at);
      } else if (code === SLASH && at + 1 < limit && text.charCodeAt(at + 1) === SLASH) {
        at = this.lineCommentEnd(at);
        pending.push(SyntaxKind.LineComment, at);
      } else if (code === LEFT_BRACE) {
        // The next entry is not a comment: the '}' before it is missing.
        if (this.inProperty && startsLine(text, at) && isNumberedEntry(text, at)) {
          this.endAt(at);
          return false;
        }
        at = this.blockCommentEnd(at);
        pending.push(SyntaxKind.BlockComment, at);
      } else {
        this.tokenStart = at;
        return true;
      }
    }
    this.endAt(limit);
    return false;
  }
  private lineCommentEnd(from: number): number {
    const { text, limit } = this;
    let at = from;
    while (at < limit && !isEol(text.charCodeAt(at))) {
      at++;
    }
    return at;
  }
  private blockCommentEnd(from: number): number {
    const end = this.comments.endOf(from, this.limit);
    if (this.comments.unclosed) {
      this.behindUnclosedComment = true;
      if (!this.peeking) {
        this.problem('unclosed-comment', from, 1);
      }
    }
    return end;
  }

  private endAt(at: number) {
    this.kind = SyntaxKind.EOF;
    this.tokenStart = at;
    this.tokenEnd = at;
  }
  private endToken(kind: number, end: number) {
    this.kind = kind;
    this.tokenEnd = end;
  }

  private scanWord() {
    const { text, limit, tokenStart } = this;
    let hash = 0;
    let at = tokenStart;
    let code = text.charCodeAt(at);
    do {
      hash = hashNext(hash, code);
      code = text.charCodeAt(++at);
    } while (at < limit && isNamePart(code));
    this.endToken(wordKind(text, tokenStart, at, hash), at);
  }

  private scanSign(code: number) {
    const { text, limit, tokenStart } = this;
    const double = tokenStart + 1 < limit ? doubleSignKind(code, text.charCodeAt(tokenStart + 1)) : 0;
    if (double) {
      this.endToken(double, tokenStart + 2);
    } else {
      this.endToken(signKind(code), tokenStart + 1);
    }
  }

  private scanNumber() {
    const { text, limit, tokenStart } = this;
    const end = this.digitsEnd(tokenStart);
    if (end === tokenStart + 1 && text.charCodeAt(tokenStart) === DIGIT_ZERO && this.letterAt(end) === LETTER_X) {
      this.endToken(SyntaxKind.Hex, this.nameEnd(end + 1)); // 0x1A, undocumented (LEX-030)
      return;
    }
    // LEX-028: in 1..5 the dots are the range
    const isDecimal = text.charCodeAt(end) === DOT && end + 1 < limit && isDigit(text.charCodeAt(end + 1));
    if (isDecimal) {
      this.scanSuffix(SyntaxKind.Decimal, this.digitsEnd(end + 1));
    } else {
      this.scanSuffix(SyntaxKind.Integer, end);
    }
  }
  /** `T`, `DT`, `D` and `L` behind the digits make a number something else. */
  private scanSuffix(kind: number, end: number) {
    const letter = this.letterAt(end);
    if (letter === LETTER_T && this.nameEndsAt(end + 1)) {
      this.endToken(SyntaxKind.Time, end + 1);
    } else if (kind !== SyntaxKind.Integer) {
      this.endToken(kind, end);
    } else if (letter === LETTER_D && this.letterAt(end + 1) === LETTER_T && this.nameEndsAt(end + 2)) {
      this.endToken(SyntaxKind.DateTime, end + 2);
    } else if (letter === LETTER_D && this.nameEndsAt(end + 1)) {
      this.endToken(SyntaxKind.Date, end + 1);
    } else if (letter === LETTER_L && this.nameEndsAt(end + 1)) {
      this.endToken(SyntaxKind.BigInteger, end + 1);
    } else {
      this.endToken(kind, end);
    }
  }
  private digitsEnd(from: number): number {
    let at = from;
    while (at < this.limit && isDigit(this.text.charCodeAt(at))) {
      at++;
    }
    return at;
  }
  private nameEnd(from: number): number {
    let at = from;
    while (at < this.limit && isNamePart(this.text.charCodeAt(at))) {
      at++;
    }
    return at;
  }
  private nameEndsAt(at: number): boolean {
    return at >= this.limit || !isNamePart(this.text.charCodeAt(at));
  }
  /** In lower case. */
  private letterAt(at: number): number {
    return at < this.limit ? this.text.charCodeAt(at) | LOWER_CASE_BIT : 0;
  }

  /** A text or quoted name ends on its line (LEX-032, LEX-002). */
  private scanQuoted(kind: number, quote: number) {
    const { text, limit } = this;
    let at = this.tokenStart + 1;
    while (at < limit) {
      const code = text.charCodeAt(at);
      if (isEol(code)) {
        break;
      }
      if (code !== quote) {
        at++;
        continue;
      }
      const isDoubled = at + 1 < limit && text.charCodeAt(at + 1) === quote;
      if (!isDoubled) {
        this.endToken(kind, at + 1);
        return;
      }
      at += 2;
    }
    this.unclosed = true;
    this.endToken(kind, this.withoutBlanksBehind(at));
  }
  private withoutBlanksBehind(end: number): number {
    let at = end;
    while (at > this.tokenStart + 1 && isBlank(this.text.charCodeAt(at - 1))) {
      at--;
    }
    return at;
  }

  /** The value of a TextConst may run over several lines (LEX-032). Extends the current text token when it is one. */
  extendText() {
    if (this.kind !== SyntaxKind.String || !this.unclosed) {
      return;
    }
    const quote = this.nextSingleQuote(this.tokenEnd);
    if (quote < this.limit && this.endsConstant(quote + 1)) {
      this.tokenEnd = quote + 1;
      this.unclosed = false;
      return;
    }
    this.farSearches.add(this.tokenStart);
  }
  /** The next quote that is not doubled, or a place from the limit on. */
  private nextSingleQuote(from: number): number {
    const { text, limit } = this;
    let at = from;
    while (at < limit) {
      if (text.charCodeAt(at) !== SINGLE_QUOTE) {
        at++;
      } else if (text.charCodeAt(at + 1) === SINGLE_QUOTE) {
        at += 2;
      } else {
        return at;
      }
    }
    return at;
  }
  private endsConstant(from: number): boolean {
    const code = this.text.charCodeAt(skipSpace(this.text, from, this.limit));
    return code === SEMICOLON || code === COMMA || code === SINGLE_QUOTE;
  }

  /** Code ends here, but the search for its end went on through a comment behind it: what that comment holds has counted. */
  protected rememberCommentsAhead() {
    const { pending } = this;
    for (let i = 0; i < pending.length; i += 2) {
      if (pending[i] === SyntaxKind.BlockComment) {
        this.farSearches.add(i ? pending[i - 1] : this.pos);
      }
    }
  }
  /** Adds the pending trivia, so that the next node starts at its first token. */
  flush() {
    const { pending } = this;
    for (let i = 0; i < pending.length; i += 2) {
      this.leaf(pending[i], pending[i + 1]);
    }
    pending.length = 0;
  }
  /** Everything before the current token becomes one piece of text that nobody looks into. */
  protected raw() {
    this.pending.length = 0;
    this.leaf(SyntaxKind.Raw, this.tokenStart);
  }
  /** Adds the current token and reads the next one. */
  bump(kind: number = this.kind) {
    this.flush();
    const { unclosed } = this;
    if (unclosed) {
      this.problem(
        this.kind === SyntaxKind.String ? 'unclosed-text' : 'unclosed-name',
        this.tokenStart,
        this.tokenEnd - this.tokenStart,
      );
    }
    this.leaf(kind, this.tokenEnd);
    this.behindUnclosedComment = false;
    this.scan();
    if (unclosed) {
      this.lastProblem = this.tokenStart; // it swallowed the rest of its line, which must not be reported again
    }
  }
  override open(kind: number) {
    this.flush();
    super.open(kind);
  }
  override close() {
    const node = super.close();
    node.reportedBehind = this.lastProblem === this.tokenStart;
    return node;
  }

  /** The kind of a later token: 1 is the one behind the current one. Consumes nothing. */
  peek(count = 1): number {
    const { kind, tokenStart, tokenEnd, unclosed, behindUnclosedComment, pending } = this;
    this.pending = [];
    this.peeking = true;
    for (let i = 0; i < count; i++) {
      this.scan();
    }
    const found = this.kind;
    this.peeking = false;
    this.pending = pending;
    this.kind = kind;
    this.tokenStart = tokenStart;
    this.tokenEnd = tokenEnd;
    this.unclosed = unclosed;
    this.behindUnclosedComment = behindUnclosedComment;
    return found;
  }

  /** Is the token the first thing on its line? */
  startsLine(): boolean {
    return startsLine(this.text, this.tokenStart);
  }
  /** `word` is in capitals. */
  isWord(word: string): boolean {
    return (
      this.kind === SyntaxKind.Ident &&
      this.tokenEnd - this.tokenStart === word.length &&
      this.text.slice(this.tokenStart, this.tokenEnd).toUpperCase() === word
    );
  }
  tokenText(): string {
    return this.kind === SyntaxKind.EOF
      ? 'end'
      : this.text.slice(this.tokenStart, Math.min(this.tokenEnd, this.tokenStart + LONGEST_DETAIL));
  }
}
