import { DOUBLE_QUOTE, lineEnd, lineStart, skipBlanks, skipSpace, startsLine, trimEnd } from './chars.ts';
import { CodeParser } from './code.ts';
import type { ProblemCode } from './green.ts';
import { K } from './kinds.ts';
import { matchAt, startsLanguage } from './landmarks.ts';

const LANGUAGE_CODE_LENGTH = 3;
const YES_OR_NO = /^(?:Yes|No)$/i;
const NUMBERED_OBJECT = /^(Table|Page|Report|Codeunit|Query|XMLport|Form|Dataport)?([ \t]*)(\d+)$/i;
const NAMED_OBJECT = /^(Table|Page|Report|Codeunit|Query|XMLport)[ \t]+(?=\S)/i;
const PERMISSION = /(TableData|Table|Page|Report|Codeunit|Query|XMLport|System)(\s+)([^=,]+?)\s*=\s*([rimdx]+)/iy;
const ALL_DIGITS = /^\d+$/;
/** A problem outside code names no more than this of the text it is about. */
const LONGEST_DETAIL = 20;
const OUTSIDE_ENTRIES = -1;

/**
 * Text outside code, which is read by character and not by token, and the values without conditions of chapter 08.
 * Each reads from `pos` to `limit`.
 */
export class SimpleValueParser extends CodeParser {
  /** The number of problems when the current entry began. */
  protected problemsBeforeEntry = OUTSIDE_ENTRIES;

  protected currentChar(): number {
    return this.text.charCodeAt(this.pos);
  }
  protected atTextEnd(): boolean {
    return this.pos >= this.text.length;
  }
  protected space() {
    this.leaf(K.Whitespace, skipSpace(this.text, this.pos));
  }
  protected blanks() {
    this.leaf(K.Whitespace, skipBlanks(this.text, this.pos));
  }
  protected spaceInValue() {
    this.leaf(K.Whitespace, skipSpace(this.text, this.pos, this.limit));
  }
  protected currentLineEnd(): number {
    return lineEnd(this.text, this.pos);
  }
  protected currentColumn(): number {
    return this.pos - lineStart(this.text, this.pos);
  }
  protected isFirstOnLine(): boolean {
    return startsLine(this.text, this.pos);
  }
  /** The end of the last thing before `pos` that is not space. */
  protected endOfPrevious(): number {
    return trimEnd(this.text, 0, this.pos);
  }

  /** A fault in the structure of an entry shifts everything after it: one mistake gives one error, the first. */
  protected fault(code: ProblemCode, at: number, width: number, detail?: string) {
    if (this.problemsBeforeEntry < 0 || this.problemCount === this.problemsBeforeEntry) {
      this.problem(code, at, width, detail);
    }
  }
  protected faultUnexpected(end: number) {
    this.fault('unexpected', this.pos, 1, this.text.slice(this.pos, Math.min(this.pos + LONGEST_DETAIL, end)));
  }
  /** Reads up to `end` and leaves nothing behind: what a grammar did not take becomes a gap. */
  protected readUpTo(end: number, read: () => void) {
    const { limit, problemCount } = this;
    this.limit = end;
    read();
    if (this.pos < end) {
      if (this.problemCount === problemCount) {
        this.faultUnexpected(end);
      }
      this.open(K.NotUnderstood);
      this.leaf(K.Raw, end);
      this.close();
    }
    this.limit = limit;
    this.stop();
  }

  /** The next place of this text in the value, or the end of the value. */
  protected find(wanted: string, from = this.pos): number {
    const at = this.text.indexOf(wanted, from);
    return at < 0 || at > this.limit ? this.limit : at;
  }
  protected word(expression: RegExp): boolean {
    const match = matchAt(expression, this.text, this.pos);
    if (!match || expression.lastIndex > this.limit) {
      return false;
    }
    this.leaf(K.Word, this.pos + match[0].length);
    return true;
  }
  protected symbol(char: string, kind: number): boolean {
    this.spaceInValue();
    if (this.pos >= this.limit || this.text[this.pos] !== char) {
      return false;
    }
    this.leaf(kind, this.pos + 1);
    return true;
  }
  protected closeParenthesis() {
    if (this.symbol(')', K.RParen)) {
      return;
    }
    this.fault('missing-token', this.endOfPrevious(), 0, ')');
    this.missing();
  }

  protected fieldList() {
    this.open(K.FieldList);
    while (this.pos < this.limit) {
      this.spaceInValue();
      const end = this.find(',');
      if (trimEnd(this.text, this.pos, end) > this.pos) {
        this.fieldName(end);
      } else {
        this.leaf(K.Whitespace, end);
      }
      if (this.pos < this.limit) {
        this.leaf(K.Comma, this.pos + 1);
      }
    }
    this.close();
  }
  /** A name with the space behind it, up to `end`. */
  protected fieldName(end: number) {
    this.wrapped(K.FieldReference, K.Name, trimEnd(this.text, this.pos, end));
    this.leaf(K.Whitespace, end);
  }
  /** A node that holds a single token. */
  protected wrapped(node: number, token: number, end: number) {
    this.open(node);
    this.leaf(token, end);
    this.close();
  }
  protected atDoubleQuote(): boolean {
    return this.currentChar() === DOUBLE_QUOTE;
  }

  protected languages() {
    this.open(K.LanguageList);
    while (this.pos < this.limit) {
      this.spaceInValue();
      this.open(K.LanguageText);
      if (startsLanguage(this.text, this.pos)) {
        this.leaf(K.LangCode, this.pos + LANGUAGE_CODE_LENGTH);
        this.leaf(K.Eq, this.pos + 1);
      }
      this.leaf(K.Text, this.languageTextEnd());
      if (this.pos < this.limit) {
        this.leaf(K.Semicolon, this.pos + 1);
      }
      this.close();
    }
    this.close();
  }
  /** A ';' ends the text of a language only where another language follows. */
  private languageTextEnd(): number {
    let end = this.find(';', this.atDoubleQuote() ? this.quotedTextEnd(this.pos) : this.pos);
    while (end < this.limit && !startsLanguage(this.text, end + 1)) {
      end = this.find(';', end + 1);
    }
    return end;
  }
  /** A text in quotes may contain ';' (DCL-011). Without its closing quote it is none, and `from` comes back. */
  private quotedTextEnd(from: number): number {
    const { text, limit } = this;
    let at = from + 1;
    while (at < limit) {
      if (text.charCodeAt(at) !== DOUBLE_QUOTE) {
        at++;
      } else if (text.charCodeAt(at + 1) === DOUBLE_QUOTE) {
        at += 2;
      } else {
        return at + 1;
      }
    }
    return from;
  }

  /** PRP-054: every comma counts, blanks are names. */
  protected options() {
    this.open(K.OptionList);
    this.option();
    while (this.pos < this.limit) {
      this.leaf(K.Comma, this.pos + 1);
      this.option();
    }
    this.close();
  }
  private option() {
    const closingQuote = this.atDoubleQuote() ? this.find('"', this.pos + 1) : this.limit;
    const from = closingQuote < this.limit ? closingQuote : this.pos;
    this.wrapped(K.OptionMember, K.Name, this.find(',', from));
  }

  protected expressionValue() {
    if (YES_OR_NO.test(this.text.slice(this.pos, this.limit))) {
      this.leaf(K.Text, this.limit);
      return;
    }
    this.start();
    this.open(K.ExpressionValue);
    this.expression();
    if (this.t !== K.EOF) {
      this.skipUntil(() => this.t === K.EOF);
    }
    this.flush();
    this.close();
    this.stop();
  }

  /** `Table18`, `Page 21`, `18` or a name (PRP-001, PRP-005). */
  protected objectReference() {
    this.open(K.ObjectReference);
    const value = this.text.slice(this.pos, this.limit);
    const numbered = NUMBERED_OBJECT.exec(value);
    if (numbered) {
      const [, type = '', blanks] = numbered;
      this.leaf(K.Word, this.pos + type.length);
      this.leaf(K.Whitespace, this.pos + blanks.length);
      this.leaf(K.Integer, this.limit);
    } else {
      const named = NAMED_OBJECT.exec(value);
      if (named) {
        this.leaf(K.Word, this.pos + named[1].length);
        this.spaceInValue();
      }
      this.leaf(K.Name, this.limit);
    }
    this.close();
  }

  /** `TableData 17=rimd,TableData 21=r` (PRP-050) */
  protected permissions() {
    this.open(K.Permissions);
    let goesOn = true;
    while (goesOn && this.pos < this.limit) {
      this.spaceInValue();
      goesOn = this.permission() && this.symbol(',', K.Comma);
    }
    this.close();
  }
  private permission(): boolean {
    const match = matchAt(PERMISSION, this.text, this.pos);
    if (!match) {
      return false;
    }
    const [, type, space, object, rights] = match;
    this.open(K.Permission);
    this.leaf(K.Word, this.pos + type.length);
    this.leaf(K.Whitespace, this.pos + space.length);
    this.leaf(ALL_DIGITS.test(object) ? K.Integer : K.Name, this.pos + object.length);
    this.spaceInValue();
    this.leaf(K.Eq, this.pos + 1);
    this.spaceInValue();
    this.leaf(K.Text, this.pos + rights.length);
    this.close();
    return true;
  }

  /** `Sales Header::Sell-to Customer No.` (PRP-033) */
  protected sourceField() {
    this.open(K.SourceField);
    const colons = this.find('::');
    if (colons < this.limit) {
      this.wrapped(K.ElementReference, K.Name, colons);
      this.leaf(K.ColonColon, colons + 2);
    }
    this.wrapped(K.FieldReference, K.Name, this.limit);
    this.close();
  }
}
