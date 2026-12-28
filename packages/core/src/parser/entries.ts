import {
  LEFT_BRACE,
  RIGHT_BRACE,
  SEMICOLON,
  isEol,
  lineStart,
  skipBlanks,
  skipSpace,
  startsLine,
  trimEnd,
} from '../text/chars.ts';
import { type Context, columnCount } from './columns.ts';
import type { Green } from '../syntax/green.ts';
import { SyntaxKind } from '../syntax/kinds.ts';
import { closesEntry, propertyNameAt, sectionNameAt, startsEntry, startsObject } from './landmarks.ts';
import { isTriggerName, isTriggerSpelling } from './property-kinds.ts';
import { PropertyValueParser } from './property-values.ts';

const MENU_NODE_GUID = /^\[\{[^}]*\}\]$/;
const CODE_START = /^(?:VAR|BEGIN)\b/i;
const LONGEST_CODE_START = 'BEGIN '.length;
const ACTIONS = 'ACTIONS';
/** A problem names no more than this of a line that was not understood. */
const LONGEST_LINE_DETAIL = 40;

/** Entries such as fields and controls, and properties, which can hold entries again: chapters 01 and 08 of the specification. */
export class EntryParser extends PropertyValueParser {
  protected closingBrace() {
    this.space();
    if (this.currentChar() === RIGHT_BRACE) {
      this.leaf(SyntaxKind.RBrace, this.pos + 1);
    } else {
      this.problem('missing-token', this.pos, 0, '}');
      this.missing();
    }
  }
  /** Skips whole lines as one visible gap. */
  protected skipLinesUntil(canGoOn: () => boolean) {
    const end = this.currentLineEnd();
    const width = Math.min(LONGEST_LINE_DETAIL, end - this.pos);
    this.problem('unexpected', this.pos, Math.max(1, width), this.text.slice(this.pos, this.pos + width));
    this.open(SyntaxKind.NotUnderstood);
    do {
      this.leaf(SyntaxKind.Raw, this.currentLineEnd());
      this.lineBreaks();
    } while (!this.atTextEnd() && !canGoOn());
    this.close();
  }
  private lineBreaks() {
    let at = this.pos;
    while (at < this.text.length && isEol(this.text.charCodeAt(at))) {
      at++;
    }
    this.leaf(SyntaxKind.Whitespace, at);
  }
  protected atObject(): boolean {
    return startsObject(this.text, this.pos) && this.isFirstOnLine();
  }
  protected atSection(): boolean {
    return sectionNameAt(this.text, this.pos) !== undefined;
  }

  /** `column` is where the opening brace stands; the closing one stands below it (FMT-020). */
  protected entries(section: string, isQuery: boolean, column: number) {
    let isBehindDamage = false;
    for (;;) {
      this.space();
      if (this.atTextEnd() || this.atObject()) {
        return;
      }
      const code = this.currentChar();
      if (code === LEFT_BRACE) {
        isBehindDamage = this.entry({ section, isQuery, inEntry: true }).hasProblem;
      } else if (code === RIGHT_BRACE) {
        if (!this.isLeftOver(column)) {
          return;
        }
        this.skipLeftOver(isBehindDamage);
      } else if (this.atSection()) {
        return;
      } else {
        this.skipLinesUntil(() => this.entriesCanGoOn());
        isBehindDamage = true;
      }
    }
  }
  private entriesCanGoOn(): boolean {
    const code = this.text.charCodeAt(skipBlanks(this.text, this.pos));
    return code === LEFT_BRACE || code === RIGHT_BRACE || this.atSection() || this.atObject();
  }
  /** The brace of an entry that was damaged, and not the end of the section. */
  private isLeftOver(column: number): boolean {
    const { text, pos } = this;
    if (!startsLine(text, pos) || pos - lineStart(text, pos) <= column) {
      return false;
    }
    const next = skipSpace(text, pos + 1);
    return text.charCodeAt(next) === RIGHT_BRACE || startsEntry(text, next);
  }
  private skipLeftOver(wasReported: boolean) {
    if (!wasReported) {
      this.problem('unexpected', this.pos, 1, '}');
    }
    this.wrapped(SyntaxKind.NotUnderstood, SyntaxKind.Raw, this.pos + 1);
  }

  protected entry(context: Context): Green {
    const { problemsBeforeEntry: outer, problemCount: before } = this;
    this.problemsBeforeEntry = before;
    this.open(SyntaxKind.Entry);
    this.leaf(SyntaxKind.LBrace, this.pos + 1);
    if (this.columns(context)) {
      this.properties(context);
    }
    this.space();
    if (closesEntry(this.text, this.pos)) {
      this.leaf(SyntaxKind.RBrace, this.pos + 1);
    } else {
      this.fault('missing-token', this.endOfPrevious(), 0, '}');
      this.missing();
    }
    // problems in the actions of a control are not problems of the control
    this.problemsBeforeEntry = outer < 0 ? outer : outer + this.problemCount - before;
    return this.close();
  }
  /** Reads the columns. False when the entry ends with them. */
  private columns(context: Context): boolean {
    const { text } = this;
    const { section } = context;
    const count = columnCount(context);
    for (let column = 1; column <= count; column++) {
      const isLast = column === count;
      this.blanks();
      const start = this.pos;
      const end = this.columnEnd(section);
      const contentEnd = trimEnd(text, start, end);
      this.column(isLast && (section === 'KEYS' || section === 'FIELDGROUPS'), contentEnd);
      if (isLast && section === 'MENUNODES' && !MENU_NODE_GUID.test(text.slice(start, contentEnd))) {
        this.fault('missing-token', contentEnd, 0, ';');
      }
      this.leaf(SyntaxKind.Whitespace, end);
      if (text.charCodeAt(end) !== SEMICOLON) {
        return this.endColumns(end, contentEnd, isLast);
      }
      this.leaf(SyntaxKind.Semicolon, end + 1);
    }
    return true;
  }
  private column(isFieldList: boolean, end: number) {
    if (isFieldList) {
      this.readUpTo(end, () => this.fieldList());
    } else if (end > this.pos) {
      this.leaf(SyntaxKind.Column, end);
    } else {
      this.missing();
    }
  }
  /** The columns stop at `end` without a ';'. False when the entry does too. */
  private endColumns(end: number, contentEnd: number, isLast: boolean): boolean {
    const { text } = this;
    const next = skipSpace(text, end);
    const isClosed = text.charCodeAt(next) === RIGHT_BRACE;
    const goesOn = !isClosed && next < text.length && !startsEntry(text, next);
    if (goesOn || (isClosed && !isLast)) {
      this.fault('missing-token', contentEnd, 0, ';');
    }
    return goesOn;
  }
  /** A list of fields may run over several lines; anything else that does is a broken entry. */
  private columnEnd(section: string): number {
    const { text } = this;
    let at = this.pos;
    while (at < text.length && !isEol(text.charCodeAt(at))) {
      if (this.endsColumn(at)) {
        return at;
      }
      at++;
    }
    const next = skipSpace(text, at);
    const goesOn =
      (section === 'KEYS' || section === 'FIELDGROUPS') &&
      next < text.length &&
      text.charCodeAt(next) !== RIGHT_BRACE &&
      !startsEntry(text, next);
    if (!goesOn) {
      return at;
    }
    at = next;
    while (at < text.length && !this.endsColumn(at)) {
      at++;
    }
    return at;
  }
  private endsColumn(at: number): boolean {
    return this.text.charCodeAt(at) === SEMICOLON || closesEntry(this.text, at);
  }

  protected properties(context: Context) {
    for (;;) {
      this.space();
      if (this.atPropertiesEnd(context) || (this.atSection() && this.isFirstOnLine())) {
        return;
      }
      if (propertyNameAt(this.text, this.pos)) {
        this.property(context);
      } else {
        this.skipToProperty(context);
      }
    }
  }
  private atPropertiesEnd({ inEntry }: Context): boolean {
    return (
      this.atTextEnd() ||
      this.currentChar() === RIGHT_BRACE ||
      this.atObject() ||
      (inEntry && startsEntry(this.text, this.pos))
    );
  }
  /** One gap, up to something that can be a property again. */
  private skipToProperty(context: Context) {
    this.faultUnexpected(this.currentLineEnd());
    this.open(SyntaxKind.NotUnderstood);
    do {
      this.leaf(SyntaxKind.Raw, this.brokenPropertyEnd());
      this.space();
    } while (!this.atPropertiesEnd(context) && !propertyNameAt(this.text, this.pos) && !this.atSection());
    this.close();
  }
  private brokenPropertyEnd(): number {
    const { text } = this;
    let at = this.pos;
    while (at < text.length && !isEol(text.charCodeAt(at)) && !this.endsColumn(at)) {
      at++;
    }
    return text.charCodeAt(at) === SEMICOLON ? at + 1 : at;
  }

  protected property(context: Context) {
    const { text } = this;
    const name = propertyNameAt(text, this.pos);
    if (!name) {
      throw new Error(`No property begins at ${this.pos}`);
    }
    this.open(SyntaxKind.Property);
    this.leaf(SyntaxKind.PropertyName, this.pos + name.length);
    this.leaf(SyntaxKind.Eq, this.pos + 1);
    const valueStart = skipSpace(text, this.pos);
    if (this.isTrigger(name, valueStart)) {
      this.trigger();
    } else if (name === 'ActionList' && text.startsWith(ACTIONS, valueStart)) {
      this.actionList();
    } else {
      this.value(name, context.inEntry);
    }
    this.close();
  }
  private isTrigger(name: string, valueStart: number): boolean {
    const code = this.text.charCodeAt(valueStart);
    const isEmpty = code === SEMICOLON || code === RIGHT_BRACE;
    return (
      (isTriggerSpelling(name) && !isEmpty) ||
      (isTriggerName(name) && CODE_START.test(this.text.slice(valueStart, valueStart + LONGEST_CODE_START)))
    );
  }
  private trigger() {
    this.start();
    this.inProperty = true;
    this.open(SyntaxKind.TriggerBody);
    this.localsAndBody();
    this.close();
    this.inProperty = false;
    this.endCode();
  }
  protected endCode() {
    this.rememberCommentsAhead();
    this.stop();
  }
  private actionList() {
    this.space();
    this.open(SyntaxKind.ActionList);
    this.leaf(SyntaxKind.SectionName, this.pos + ACTIONS.length);
    this.space();
    if (this.currentChar() === LEFT_BRACE) {
      const column = this.currentColumn();
      this.leaf(SyntaxKind.LBrace, this.pos + 1);
      this.entries(ACTIONS, false, column);
      this.closingBrace();
    }
    this.close();
    this.blanks();
    if (this.currentChar() === SEMICOLON) {
      this.leaf(SyntaxKind.Semicolon, this.pos + 1);
    }
  }
}
