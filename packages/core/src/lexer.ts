import { Builder } from './builder.ts';
import { isBlank, isDigit, isEol, isNamePart, isNameStart, isSpace } from './chars.ts';
import { K } from './kinds.ts';

const WORDS: Record<string, number> = {
  AND: K.And, ARRAY: K.Array, ASSERTERROR: K.AssertError, BEGIN: K.Begin, CASE: K.Case, DIV: K.Div, DO: K.Do, DOWNTO: K.DownTo,
  ELSE: K.Else, END: K.End, EVENT: K.Event, EXIT: K.Exit, FALSE: K.False, FOR: K.For, FOREACH: K.ForEach, IF: K.If, IN: K.In,
  LOCAL: K.Local, MOD: K.Mod, NOT: K.Not, OF: K.Of, OR: K.Or, PROCEDURE: K.Procedure, REPEAT: K.Repeat, TEMPORARY: K.Temporary,
  THEN: K.Then, TO: K.To, TRUE: K.True, UNTIL: K.Until, VAR: K.Var, WHILE: K.While, WITH: K.With, XOR: K.Xor,
};
// A small hash table over case-folded characters: no string is created for an identifier.
const SIZE = 1024;
const hashOf = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + (s.charCodeAt(i) | 32)) | 0; return h & (SIZE - 1); };
const buckets: (string | undefined)[][] = Array.from({ length: SIZE }, () => []);
for (const w of Object.keys(WORDS)) buckets[hashOf(w)].push(w);
const wordKind = (text: string, start: number, end: number, hash: number): number => {
  for (const w of buckets[hash & (SIZE - 1)]) {
    if (w!.length !== end - start) continue;
    let i = 0;
    while (i < w!.length && (text.charCodeAt(start + i) & ~32) === w!.charCodeAt(i)) i++;
    if (i === w!.length) return WORDS[w!];
  }
  return K.Ident;
};

/** Text that belongs to code cannot follow in a comment: a sign that a nested `{` was only a character (LEX-042). */
const CODE_IN_COMMENT = /[\r\n][ \t]*(?:(?:LOCAL )?PROCEDURE [^\r\n]*@\d+\(|EVENT [^\r\n]*@-?\d+::|END\.[ \t]*[\r\n])/;

/**
 * The lexer for code. It holds one token ahead: `t` from `ts` to `te`, with the trivia before it pending.
 * Section and property decide where code begins and ends (FMT-021); `limit` is that end.
 */
export class Lexer extends Builder {
  t: number = K.EOF;
  ts = 0;
  te = 0;
  /** The token is an unclosed text or name. */
  broken = false;
  limit: number;
  /** Where the last problem was reported: one mistake gives one error. */
  protected lastProblem = -1;
  /** Trivia before the token: kind, end, kind, end … */
  private pending: number[] = [];

  constructor(text: string, pos = 0) { super(text, pos); this.limit = text.length; }

  /** Starts reading code at `pos`. */
  start() { this.te = this.pos; this.scan(); }

  scan() {
    const { text, limit, pending } = this;
    let i = this.te;
    pending.length = 0;
    this.broken = false;
    let c = 0;
    for (;;) {
      if (i >= limit) { this.t = K.EOF; this.ts = this.te = limit; return; }
      c = text.charCodeAt(i);
      if (isSpace(c)) {
        do i++; while (i < limit && isSpace(text.charCodeAt(i)));
        pending.push(K.Whitespace, i);
      } else if (c === 47 && text.charCodeAt(i + 1) === 47 && i + 1 < limit) {
        do i++; while (i < limit && !isEol(text.charCodeAt(i)));
        pending.push(K.LineComment, i);
      } else if (c === 123) {
        i = this.commentEnd(i);
        pending.push(K.BlockComment, i);
      } else break;
    }
    this.ts = i;
    if (isNameStart(c)) {
      let hash = 0;
      do { hash = (hash * 31 + (c | 32)) | 0; c = text.charCodeAt(++i); } while (i < limit && isNamePart(c));
      this.te = i;
      this.t = i - this.ts < 2 || i - this.ts > 11 ? K.Ident : wordKind(text, this.ts, i, hash);
      return;
    }
    if (isDigit(c)) { this.number(i); return; }
    const next = i + 1 < limit ? text.charCodeAt(i + 1) : 0;
    let kind: number = K.Unknown, width = 1;
    switch (c) {
      case 34: case 39: this.quoted(i, c); return;
      case 40: kind = K.LParen; break;
      case 41: kind = K.RParen; break;
      case 42: kind = K.Star; if (next === 61) { kind = K.StarAssign; width = 2; } break;
      case 43: kind = K.Plus; if (next === 61) { kind = K.PlusAssign; width = 2; } break;
      case 44: kind = K.Comma; break;
      case 45: kind = K.Minus; if (next === 61) { kind = K.MinusAssign; width = 2; } break;
      case 46: kind = K.Dot; if (next === 46) { kind = K.DotDot; width = 2; } break;
      case 47: kind = K.Slash; if (next === 61) { kind = K.SlashAssign; width = 2; } break;
      case 58: kind = K.Colon; if (next === 58) { kind = K.ColonColon; width = 2; } else if (next === 61) { kind = K.Assign; width = 2; } break;
      case 59: kind = K.Semicolon; break;
      case 60: kind = K.Less; if (next === 61) { kind = K.LessEq; width = 2; } else if (next === 62) { kind = K.NotEq; width = 2; } break;
      case 61: kind = K.Eq; break;
      case 62: kind = K.Greater; if (next === 61) { kind = K.GreaterEq; width = 2; } break;
      case 64: kind = K.At; break;
      case 91: kind = K.LBracket; break;
      case 93: kind = K.RBracket; break;
      case 125: kind = K.RBrace; break;
    }
    this.t = kind;
    this.te = i + width;
  }

  private number(i: number) {
    const { text, limit } = this;
    const from = i;
    const digits = () => { while (i < limit && isDigit(text.charCodeAt(i))) i++; };
    const letter = (at: number) => (at < limit ? text.charCodeAt(at) | 32 : 0);
    const endsAt = (at: number) => at >= limit || !isNamePart(text.charCodeAt(at));
    digits();
    let kind: number = K.Integer;
    if (i === from + 1 && text.charCodeAt(from) === 48 && letter(i) === 120) { // 0x1A, undocumented (LEX-030)
      i++;
      while (i < limit && isNamePart(text.charCodeAt(i))) i++;
      kind = K.Hex;
    } else {
      // LEX-028: in 1..5 the dots are the range
      if (text.charCodeAt(i) === 46 && i + 1 < limit && isDigit(text.charCodeAt(i + 1))) { i++; digits(); kind = K.Decimal; }
      if (letter(i) === 116 && endsAt(i + 1)) { i++; kind = K.Time; }
      else if (kind === K.Integer) {
        if (letter(i) === 100 && letter(i + 1) === 116 && endsAt(i + 2)) { i += 2; kind = K.DateTime; }
        else if (letter(i) === 100 && endsAt(i + 1)) { i++; kind = K.Date; }
        else if (letter(i) === 108 && endsAt(i + 1)) { i++; kind = K.BigInteger; }
      }
    }
    this.t = kind;
    this.te = i;
  }

  /** A text or quoted name ends on its line (LEX-032, LEX-002). */
  private quoted(i: number, quote: number) {
    const { text, limit } = this;
    this.t = quote === 34 ? K.QuotedIdent : K.String;
    for (i++; i < limit; i++) {
      const c = text.charCodeAt(i);
      if (isEol(c)) break;
      if (c !== quote) continue;
      if (text.charCodeAt(i + 1) === quote && i + 1 < limit) { i++; continue; }
      this.te = i + 1;
      return;
    }
    while (i > this.ts + 1 && isBlank(text.charCodeAt(i - 1))) i--;
    this.te = i;
    this.broken = true;
  }

  /** The value of a TextConst may run over several lines (LEX-032). Extends the current text token when it is one. */
  extendText() {
    if (this.t !== K.String || !this.broken) return;
    const { text, limit } = this;
    for (let i = this.te; i < limit; i++) {
      if (text.charCodeAt(i) !== 39) continue;
      if (text.charCodeAt(i + 1) === 39) { i++; continue; }
      let after = i + 1;
      while (after < limit && isSpace(text.charCodeAt(after))) after++;
      const c = text.charCodeAt(after);
      if (c === 59 || c === 44 || c === 39) { this.te = i + 1; this.broken = false; return; }
      break;
    }
    this.lookedFar = true;
  }

  commentEnd(from: number): number {
    const { text, limit } = this;
    let depth = 0, first = -1;
    for (let i = from; i < limit; i++) {
      const c = text.charCodeAt(i);
      if (c === 123) depth++;
      else if (c === 125) {
        if (first < 0) first = i + 1;
        if (--depth === 0) {
          if (i + 1 === first || !CODE_IN_COMMENT.test(text.slice(first, i))) return i + 1;
          this.lookedFar = true;
          return first;
        }
      }
    }
    this.lookedFar = true;
    if (first >= 0) return first;
    this.problem('unclosed-comment', from, 1);
    return limit;
  }

  /** Adds the pending trivia, so that the next node starts at its first token. */
  flush() {
    const { pending } = this;
    for (let i = 0; i < pending.length; i += 2) this.leaf(pending[i], pending[i + 1]);
    pending.length = 0;
  }
  /** Adds the current token and reads the next one. */
  bump(kind: number = this.t) {
    this.flush();
    const { broken } = this;
    if (broken) this.problem(this.t === K.String ? 'unclosed-text' : 'unclosed-name', this.ts, this.te - this.ts);
    this.leaf(kind, this.te);
    this.scan();
    if (broken) this.lastProblem = this.ts; // it swallowed the rest of its line, which must not be reported again
  }
  override open(kind: number) { this.flush(); super.open(kind); }

  /** The kinds of the next tokens after the current one, without consuming anything. */
  peek(count = 1): number {
    const { t, ts, te, broken, lookedFar } = this, pending = this.pending;
    this.pending = [];
    const problem = this.problem;
    this.problem = () => {};
    for (let i = 0; i < count; i++) this.scan();
    const found = this.t;
    this.problem = problem;
    this.pending = pending;
    this.t = t; this.ts = ts; this.te = te; this.broken = broken; this.lookedFar = lookedFar || this.lookedFar;
    return found;
  }

  /** Is the token the first thing on its line? */
  startsLine(at = this.ts): boolean {
    let i = at - 1;
    while (i >= 0 && isBlank(this.text.charCodeAt(i))) i--;
    return i < 0 || isEol(this.text.charCodeAt(i));
  }
  isWord(word: string): boolean {
    return this.t === K.Ident && this.te - this.ts === word.length && this.text.slice(this.ts, this.te).toUpperCase() === word;
  }
  tokenText(): string { return this.t === K.EOF ? 'end' : this.text.slice(this.ts, Math.min(this.te, this.ts + 40)); }
}
