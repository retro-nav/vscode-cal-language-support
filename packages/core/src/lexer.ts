import { Builder } from './builder.ts';
import { isBlank, isDigit, isEol, isNamePart, isNameStart, isSpace } from './chars.ts';
import { K } from './kinds.ts';

const WORDS: Record<string, number> = {
  AND: K.And,
  ARRAY: K.Array,
  ASSERTERROR: K.AssertError,
  BEGIN: K.Begin,
  CASE: K.Case,
  DIV: K.Div,
  DO: K.Do,
  DOWNTO: K.DownTo,
  ELSE: K.Else,
  END: K.End,
  EVENT: K.Event,
  EXIT: K.Exit,
  FALSE: K.False,
  FOR: K.For,
  FOREACH: K.ForEach,
  IF: K.If,
  IN: K.In,
  LOCAL: K.Local,
  MOD: K.Mod,
  NOT: K.Not,
  OF: K.Of,
  OR: K.Or,
  PROCEDURE: K.Procedure,
  REPEAT: K.Repeat,
  TEMPORARY: K.Temporary,
  THEN: K.Then,
  TO: K.To,
  TRUE: K.True,
  UNTIL: K.Until,
  VAR: K.Var,
  WHILE: K.While,
  WITH: K.With,
  XOR: K.Xor,
};
export const reservedWords = Object.keys(WORDS);
// A small hash table over case-folded characters: no string is created for an identifier.
const SIZE = 1024;
const hashOf = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (h * 31 + (s.charCodeAt(i) | 32)) | 0;
  }
  return h & (SIZE - 1);
};
const buckets: (string | undefined)[][] = Array.from({ length: SIZE }, () => []);
for (const w of Object.keys(WORDS)) {
  buckets[hashOf(w)].push(w);
}
const wordKind = (text: string, start: number, end: number, hash: number): number => {
  for (const w of buckets[hash & (SIZE - 1)]) {
    if (w!.length !== end - start) {
      continue;
    }
    let i = 0;
    while (i < w!.length && (text.charCodeAt(start + i) & ~32) === w!.charCodeAt(i)) {
      i++;
    }
    if (i === w!.length) {
      return WORDS[w!];
    }
  }
  return K.Ident;
};

/**
 * Lines that stand between the parts of an object and not in a comment: a function, the end of the code, the next entry.
 * They show that a `{` was only a character, or was never closed (LEX-042).
 */
const STRUCTURE =
  /[\r\n][ \t]*(?:(?:LOCAL )?PROCEDURE [^\r\n]*@\d+\(|EVENT [^\r\n]*@-?\d+::|END\.[ \t]*[\r\n]|\{[ \t]*\d+[ \t]*;)/;
const CLOSE = /\}/g;
const STRUCTURE_AHEAD = new RegExp(STRUCTURE.source, 'g');
/** Where reading can go on after a comment that was never closed. */
const RESUME =
  /[\r\n][ \t]*(?:(?:\[(?:[^\r\n\]"']|"[^\r\n"]*"|'[^\r\n']*')*\]\s*)*(?:LOCAL )?PROCEDURE [^\r\n]*@\d+\(|EVENT [^\r\n]*@-?\d+::|\{[ \t]*\d+[ \t]*;)|[\r\n][ \t]{0,4}BEGIN\s+(?:END\.|\{)/g;
/** The end of a trigger and of its entry, which a comment has taken along. */
const TRIGGER_END = /[\r\n][ \t]*END;?\s*\}$/i;
const NEXT_ENTRY = /\{[ \t]*\d+[ \t]*;/y;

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
  /** An unclosed comment stands before the token. What is missing there was already reported. */
  protected torn = false;
  /** The code belongs to a property, so a following property or entry ends it. */
  protected inProperty = false;
  /** Trivia before the token: kind, end, kind, end … */
  private pending: number[] = [];

  constructor(text: string, pos = 0) {
    super(text, pos);
    this.limit = text.length;
  }

  /** Starts reading code at `pos`. */
  start() {
    this.torn = false;
    this.lastProblem = -1;
    this.te = this.pos;
    this.scan();
  }

  scan() {
    const { text, limit, pending } = this;
    let i = this.te;
    pending.length = 0;
    this.broken = false;
    let c = 0;
    for (;;) {
      if (i >= limit) {
        this.t = K.EOF;
        this.ts = this.te = limit;
        return;
      }
      c = text.charCodeAt(i);
      if (isSpace(c)) {
        do {
          i++;
        } while (i < limit && isSpace(text.charCodeAt(i)));
        pending.push(K.Whitespace, i);
      } else if (c === 47 && text.charCodeAt(i + 1) === 47 && i + 1 < limit) {
        do {
          i++;
        } while (i < limit && !isEol(text.charCodeAt(i)));
        pending.push(K.LineComment, i);
      } else if (c === 123) {
        if (this.inProperty && this.startsLine(i)) {
          // the next entry, not a comment: the '}' before it is missing
          NEXT_ENTRY.lastIndex = i;
          if (NEXT_ENTRY.test(text)) {
            this.t = K.EOF;
            this.ts = this.te = i;
            return;
          }
        }
        i = this.commentEnd(i);
        pending.push(K.BlockComment, i);
      } else {
        break;
      }
    }
    this.ts = i;
    if (isNameStart(c)) {
      let hash = 0;
      do {
        hash = (hash * 31 + (c | 32)) | 0;
        c = text.charCodeAt(++i);
      } while (i < limit && isNamePart(c));
      this.te = i;
      this.t = i - this.ts < 2 || i - this.ts > 11 ? K.Ident : wordKind(text, this.ts, i, hash);
      return;
    }
    if (isDigit(c)) {
      this.number(i);
      return;
    }
    const next = i + 1 < limit ? text.charCodeAt(i + 1) : 0;
    let kind: number = K.Unknown;
    let width = 1;
    switch (c) {
      case 34:
      case 39:
        this.quoted(i, c);
        return;
      case 40:
        kind = K.LParen;
        break;
      case 41:
        kind = K.RParen;
        break;
      case 42:
        kind = K.Star;
        if (next === 61) {
          kind = K.StarAssign;
          width = 2;
        }
        break;
      case 43:
        kind = K.Plus;
        if (next === 61) {
          kind = K.PlusAssign;
          width = 2;
        }
        break;
      case 44:
        kind = K.Comma;
        break;
      case 45:
        kind = K.Minus;
        if (next === 61) {
          kind = K.MinusAssign;
          width = 2;
        }
        break;
      case 46:
        kind = K.Dot;
        if (next === 46) {
          kind = K.DotDot;
          width = 2;
        }
        break;
      case 47:
        kind = K.Slash;
        if (next === 61) {
          kind = K.SlashAssign;
          width = 2;
        }
        break;
      case 58:
        kind = K.Colon;
        if (next === 58) {
          kind = K.ColonColon;
          width = 2;
        } else if (next === 61) {
          kind = K.Assign;
          width = 2;
        }
        break;
      case 59:
        kind = K.Semicolon;
        break;
      case 60:
        kind = K.Less;
        if (next === 61) {
          kind = K.LessEq;
          width = 2;
        } else if (next === 62) {
          kind = K.NotEq;
          width = 2;
        }
        break;
      case 61:
        kind = K.Eq;
        break;
      case 62:
        kind = K.Greater;
        if (next === 61) {
          kind = K.GreaterEq;
          width = 2;
        }
        break;
      case 64:
        kind = K.At;
        break;
      case 91:
        kind = K.LBracket;
        break;
      case 93:
        kind = K.RBracket;
        break;
      case 125:
        kind = K.RBrace;
        break;
    }
    this.t = kind;
    this.te = i + width;
  }

  private number(i: number) {
    const { text, limit } = this;
    const from = i;
    const digits = () => {
      while (i < limit && isDigit(text.charCodeAt(i))) {
        i++;
      }
    };
    const letter = (at: number) => (at < limit ? text.charCodeAt(at) | 32 : 0);
    const endsAt = (at: number) => at >= limit || !isNamePart(text.charCodeAt(at));
    digits();
    let kind: number = K.Integer;
    if (i === from + 1 && text.charCodeAt(from) === 48 && letter(i) === 120) {
      // 0x1A, undocumented (LEX-030)
      i++;
      while (i < limit && isNamePart(text.charCodeAt(i))) {
        i++;
      }
      kind = K.Hex;
    } else {
      // LEX-028: in 1..5 the dots are the range
      if (text.charCodeAt(i) === 46 && i + 1 < limit && isDigit(text.charCodeAt(i + 1))) {
        i++;
        digits();
        kind = K.Decimal;
      }
      if (letter(i) === 116 && endsAt(i + 1)) {
        i++;
        kind = K.Time;
      } else if (kind === K.Integer) {
        if (letter(i) === 100 && letter(i + 1) === 116 && endsAt(i + 2)) {
          i += 2;
          kind = K.DateTime;
        } else if (letter(i) === 100 && endsAt(i + 1)) {
          i++;
          kind = K.Date;
        } else if (letter(i) === 108 && endsAt(i + 1)) {
          i++;
          kind = K.BigInteger;
        }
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
      if (isEol(c)) {
        break;
      }
      if (c !== quote) {
        continue;
      }
      if (text.charCodeAt(i + 1) === quote && i + 1 < limit) {
        i++;
        continue;
      }
      this.te = i + 1;
      return;
    }
    while (i > this.ts + 1 && isBlank(text.charCodeAt(i - 1))) {
      i--;
    }
    this.te = i;
    this.broken = true;
  }

  /** The value of a TextConst may run over several lines (LEX-032). Extends the current text token when it is one. */
  extendText() {
    if (this.t !== K.String || !this.broken) {
      return;
    }
    const { text, limit } = this;
    for (let i = this.te; i < limit; i++) {
      if (text.charCodeAt(i) !== 39) {
        continue;
      }
      if (text.charCodeAt(i + 1) === 39) {
        i++;
        continue;
      }
      let after = i + 1;
      while (after < limit && isSpace(text.charCodeAt(after))) {
        after++;
      }
      const c = text.charCodeAt(after);
      if (c === 59 || c === 44 || c === 39) {
        this.te = i + 1;
        this.broken = false;
        return;
      }
      break;
    }
    this.far.add(this.ts);
  }

  /** Each `{` with the end of the `}` that closes it, from the first place that was asked for. Found once: many comments may need it. */
  private pairs: Map<number, number> | null = null;
  private pairsFrom = 0;
  private closing(from: number): number {
    if (!this.pairs || from < this.pairsFrom) {
      const { text } = this;
      const open: number[] = [];
      this.pairs = new Map();
      this.pairsFrom = from;
      for (let i = from; i < text.length; i++) {
        const c = text.charCodeAt(i);
        if (c === 123) {
          open.push(i);
        } else if (c === 125 && open.length) {
          this.pairs.set(open.pop()!, i + 1);
        }
      }
    }
    return this.pairs.get(from) ?? -1;
  }
  /** What was found last with each expression: from there on, nothing stands before it. */
  private readonly seen = new Map<RegExp, { from: number; at: number; end: number }>();
  private ahead(re: RegExp, from: number) {
    const last = this.seen.get(re);
    if (last && from >= last.from && from <= last.at) {
      return last;
    }
    re.lastIndex = from;
    const m = re.exec(this.text);
    const found = { from, at: m ? m.index : Number.POSITIVE_INFINITY, end: m ? re.lastIndex : 0 };
    this.seen.set(re, found);
    return found;
  }
  /** Does a line of the structure stand between these places? */
  private holdsStructure(from: number, to: number) {
    const found = this.ahead(STRUCTURE_AHEAD, from);
    return found.at < to && (found.end <= to || STRUCTURE.test(this.text.slice(from, to)));
  }

  commentEnd(from: number): number {
    const { text, limit } = this;
    const { at } = this.ahead(CLOSE, from);
    const first = at < limit ? at + 1 : -1;
    let end = first;
    if (first >= 0 && text.slice(from + 1, first).includes('{')) {
      end = this.closing(from);
      if (end > limit) {
        end = -1;
      }
    }
    if (end >= 0 && end === first) {
      if (!this.tookStructure(from, end)) {
        return end;
      }
    } else {
      if (end >= 0 && !this.holdsStructure(first, end - 1)) {
        return end;
      }
      this.far.add(from);
      if (first >= 0 && (!this.holdsStructure(from, first - 1) || this.isDocumentation(from, first))) {
        return first;
      }
    }
    this.far.add(from);
    this.torn = true;
    this.problem('unclosed-comment', from, 1);
    const trigger = end === first && end >= 0 ? TRIGGER_END.exec(text.slice(from, end)) : null;
    const next = this.ahead(RESUME, from);
    return Math.min(trigger ? from + trigger.index : limit, next.end <= limit ? next.at : limit);
  }
  /** In code an END follows every comment. Where a section or the next entry follows, the `}` belonged to them. */
  private tookStructure(from: number, end: number): boolean {
    const { text } = this;
    if (this.limit !== text.length) {
      return false;
    }
    let i = end;
    while (i < text.length && isSpace(text.charCodeAt(i))) {
      i++;
    }
    const c = text.charCodeAt(i);
    if (c === 123) {
      NEXT_ENTRY.lastIndex = i;
      return NEXT_ENTRY.test(text) && TRIGGER_END.test(text.slice(from, end));
    }
    if (c !== 125 && i < text.length) {
      return false;
    }
    const comment = text.slice(from, end);
    return STRUCTURE.test(comment) || TRIGGER_END.test(comment);
  }
  /** History may quote whole functions (FMT-051). */
  private isDocumentation(from: number, end: number): boolean {
    return (
      /\bBEGIN\s*$/i.test(this.text.slice(Math.max(0, from - 40), from)) &&
      /^\s*END\.\s*\}/.test(this.text.slice(end, end + 200)) &&
      !/[\r\n][ \t]*BEGIN\s*\{/.test(this.text.slice(from, end))
    );
  }

  /** Code ends here, but the search for its end went on through a comment behind it: what that comment holds has counted. */
  protected lookedThrough() {
    const { pending } = this;
    for (let i = 0; i < pending.length; i += 2) {
      if (pending[i] === K.BlockComment) {
        this.far.add(i ? pending[i - 1] : this.pos);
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
    this.leaf(K.Raw, this.ts);
  }
  /** Adds the current token and reads the next one. */
  bump(kind: number = this.t) {
    this.flush();
    const { broken } = this;
    if (broken) {
      this.problem(this.t === K.String ? 'unclosed-text' : 'unclosed-name', this.ts, this.te - this.ts);
    }
    this.leaf(kind, this.te);
    this.torn = false;
    this.scan();
    if (broken) {
      this.lastProblem = this.ts; // it swallowed the rest of its line, which must not be reported again
    }
  }
  override open(kind: number) {
    this.flush();
    super.open(kind);
  }
  override close() {
    const node = super.close();
    node.spills = this.lastProblem === this.ts;
    return node;
  }

  /** The kinds of the next tokens after the current one, without consuming anything. */
  peek(count = 1): number {
    const { t, ts, te, broken, torn } = this;
    const pending = this.pending;
    this.pending = [];
    const problem = this.problem;
    this.problem = () => {};
    for (let i = 0; i < count; i++) {
      this.scan();
    }
    const found = this.t;
    this.problem = problem;
    this.pending = pending;
    this.t = t;
    this.ts = ts;
    this.te = te;
    this.broken = broken;
    this.torn = torn;
    return found;
  }

  /** Is the token the first thing on its line? */
  startsLine(at = this.ts): boolean {
    let i = at - 1;
    while (i >= 0 && isBlank(this.text.charCodeAt(i))) {
      i--;
    }
    return i < 0 || isEol(this.text.charCodeAt(i));
  }
  isWord(word: string): boolean {
    return (
      this.t === K.Ident &&
      this.te - this.ts === word.length &&
      this.text.slice(this.ts, this.te).toUpperCase() === word
    );
  }
  tokenText(): string {
    return this.t === K.EOF ? 'end' : this.text.slice(this.ts, Math.min(this.te, this.ts + 40));
  }
}
