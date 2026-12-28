import { isBlank, isDigit, isEol, isSpace } from './chars.ts';
import { CodeParser } from './code.ts';
import type { Green } from './green.ts';
import { K } from './kinds.ts';
import { isTriggerName, isTriggerSpelling, valueKind } from './property-kinds.ts';

/** Number of positional columns before the properties of an entry (FMT-041). */
export const COLUMNS: Record<string, number> = {
  FIELDS: 4,
  KEYS: 2,
  FIELDGROUPS: 3,
  CONTROLS: 3,
  ACTIONS: 3,
  DATASET: 4,
  LABELS: 2,
  ELEMENTS: 5,
  MENUNODES: 2,
  EVENTS: 2,
};
export const QUERY_COLUMNS = 4;
const PROPERTY_SECTIONS = new Set(['OBJECT-PROPERTIES', 'PROPERTIES']);
const OBJECT_START = /OBJECT[ \t]+\[?[ \t]*[A-Za-z]+[ \t]+\d/iy;
const SECTION_START = /[ \t]*([A-Z][A-Z-]+)[ \t]*(?:\r\n|\n|\r)\s*\{/y;
const PROPERTY_START = /[A-Za-z][A-Za-z0-9 /&.:_-]*=/y;
const LANGUAGE_START = /\s*(?:[A-Z]{3}|@@@)=/y;
/** An entry begins with its number, a GUID, an empty column, or the type of a menu node (FMT-043). */
const ENTRY_START = /\{[ \t]*(?:[\d[;]|[A-Za-z]+[ \t]*;)/y;
/** A line that cannot be the last one of a value. */
const GOES_ON = /(?:[,(=+*/<>:[-]|\b(?:AND|OR|XOR|NOT|DIV|MOD|IN|IF|ELSE|WHERE))$/i;
const CONDITION = /=\s*(?:CONST|FIELD|FILTER)|\sWHERE\b/i;
const FILTER_KEYWORD = /[^=()]*(?:\([^=]*)?=\s*(?:CONST|FIELD|FILTER)\s*\(/iy;
const FILTER_VALUE = /=\s*(CONST|FIELD|FILTER)\s*\(/gi;
const END_OF_FORMULA = /\s*\)?\s*(?:$|\]|,|ELSE\b)/iy;
/** Lines between two objects, where the rest of an unknown object ends (FMT-013). */
const OBJECT_END = /(?:\r\n|\n|\r)\}/g;

const at = (re: RegExp, text: string, pos: number) => {
  re.lastIndex = pos;
  return re.exec(text);
};

/** What a part of the file needs to know about its surroundings, to be read again on its own. */
export interface Context {
  section: string;
  isQuery: boolean;
  inEntry: boolean;
}

/** Everything around the code: chapters 01 and 08 of the specification. */
export class Parser extends CodeParser {
  context: Context = { section: '', isQuery: false, inEntry: false };

  private char() {
    return this.text.charCodeAt(this.pos);
  }
  private get done() {
    return this.pos >= this.text.length;
  }
  private space() {
    let i = this.pos;
    while (i < this.text.length && isSpace(this.text.charCodeAt(i))) {
      i++;
    }
    this.leaf(K.Whitespace, i);
  }
  private blanks() {
    let i = this.pos;
    while (i < this.text.length && isBlank(this.text.charCodeAt(i))) {
      i++;
    }
    this.leaf(K.Whitespace, i);
  }
  private lineEnd(from = this.pos) {
    let i = from;
    while (i < this.text.length && !isEol(this.text.charCodeAt(i))) {
      i++;
    }
    return i;
  }
  /** `open` of the lexer adds pending trivia; outside code there is none. */
  private leave() {
    this.ts = this.te = this.pos;
    this.t = K.EOF;
    this.forget();
  }
  private forget() {
    this.start0();
  }
  private start0() {
    const limit = this.limit;
    this.limit = this.pos;
    this.start();
    this.limit = limit;
  }

  // ---- objects

  document(): Green {
    this.leave();
    this.open(K.Document);
    while (!this.done) {
      this.space();
      if (this.done) {
        break;
      }
      if (at(OBJECT_START, this.text, this.pos)) {
        this.object();
      } else {
        this.skipLines(() => at(OBJECT_START, this.text, this.pos) !== null);
      }
    }
    this.close();
    return this.take();
  }
  /** Skips whole lines as one visible gap. */
  private skipLines(stop: () => boolean) {
    this.problem(
      'unexpected',
      this.pos,
      Math.max(1, Math.min(40, this.lineEnd() - this.pos)),
      this.text.slice(this.pos, Math.min(this.pos + 40, this.lineEnd())),
    );
    this.open(K.NotUnderstood);
    do {
      this.leaf(K.Raw, this.lineEnd());
      let i = this.pos;
      while (i < this.text.length && isEol(this.text.charCodeAt(i))) {
        i++;
      }
      this.leaf(K.Whitespace, i);
    } while (!this.done && !stop());
    this.close();
  }
  private object() {
    this.open(K.ObjectDecl);
    const type = this.objectHeader();
    this.space();
    if (this.char() !== 123) {
      this.problem('missing-token', this.pos, 0, '{');
      this.close();
      return;
    }
    if (/^(form|dataport)$/i.test(type)) {
      this.opaqueObject();
    } else {
      this.leaf(K.LBrace, this.pos + 1);
      this.sections(type.toLowerCase() === 'query');
      this.closingBrace();
    }
    this.close();
  }
  private closingBrace() {
    this.space();
    if (this.char() === 125) {
      this.leaf(K.RBrace, this.pos + 1);
    } else {
      this.problem('missing-token', this.pos, 0, '}');
      this.missing();
    }
  }
  private objectHeader(): string {
    const { text } = this;
    const end = this.lineEnd();
    this.open(K.ObjectHeader);
    this.leaf(K.Word, this.pos + 6);
    this.blanks();
    // FMT-012: only a pair of brackets around everything is not part of the name
    let last = end;
    while (last > this.pos && isBlank(text.charCodeAt(last - 1))) {
      last--;
    }
    const wrapped = this.char() === 91 && text.charCodeAt(last - 1) === 93;
    if (wrapped) {
      this.leaf(K.LBracket, this.pos + 1);
      last--;
      this.blanks();
    }
    while (last > this.pos && isBlank(text.charCodeAt(last - 1))) {
      last--;
    }
    let i = this.pos;
    while (!isBlank(text.charCodeAt(i)) && i < last) {
      i++;
    }
    const type = text.slice(this.pos, i);
    this.leaf(K.Word, i);
    this.blanks();
    for (i = this.pos; isDigit(text.charCodeAt(i)); i++) {}
    this.leaf(K.Integer, i);
    this.blanks();
    this.leaf(K.ObjectName, last);
    if (wrapped) {
      this.blanks();
      this.leaf(K.RBracket, this.pos + 1);
    }
    this.blanks();
    this.close();
    return type;
  }
  private opaqueObject() {
    this.open(K.OpaqueBlock);
    OBJECT_END.lastIndex = this.pos;
    const end = OBJECT_END.exec(this.text);
    if (!end) {
      this.far.add(this.pos);
    }
    this.leaf(K.Raw, end ? OBJECT_END.lastIndex : this.text.length);
    this.close();
  }

  // ---- sections

  private startsLineHere() {
    let i = this.pos - 1;
    while (i >= 0 && isBlank(this.text.charCodeAt(i))) {
      i--;
    }
    return i < 0 || isEol(this.text.charCodeAt(i));
  }
  private atObject() {
    return at(OBJECT_START, this.text, this.pos) !== null && this.startsLineHere();
  }
  private sections(isQuery: boolean) {
    for (;;) {
      this.space();
      if (this.done || this.char() === 125 || this.atObject()) {
        return;
      }
      const head = at(SECTION_START, this.text, this.pos);
      if (head) {
        this.section(head[1], isQuery);
      } else {
        this.skipLines(
          () =>
            at(SECTION_START, this.text, this.pos) !== null ||
            (this.char() === 125 && this.lineStart() === this.pos) ||
            this.atObject(),
        );
      }
    }
  }
  private lineStart() {
    let i = this.pos;
    while (i > 0 && !isEol(this.text.charCodeAt(i - 1))) {
      i--;
    }
    return i;
  }
  section(name: string, isQuery: boolean) {
    const indent = this.pos - this.lineStart();
    this.open(K.Section);
    this.leaf(K.SectionName, this.pos + name.length);
    this.space();
    if (name === 'RDLDATA' || name === 'WORDLAYOUT') {
      this.rawSection(name, indent);
      this.close();
      return;
    }
    const column = this.pos - this.lineStart();
    this.leaf(K.LBrace, this.pos + 1);
    if (name === 'CODE') {
      this.inProperty = false;
      this.codeSection();
      this.lookedThrough();
      this.leave();
    } else if (PROPERTY_SECTIONS.has(name)) {
      this.properties({ section: name, isQuery, inEntry: false });
    } else if (name === 'REQUESTPAGE' || name === 'REQUESTFORM') {
      this.sections(isQuery);
    } else if (COLUMNS[name]) {
      this.entries(name, isQuery, column);
    } else {
      this.unknownSection(indent);
      this.close();
      return;
    }
    this.closingBrace();
    this.close();
  }
  /** Embedded layouts hold no C/AL and are not read (FMT-022). */
  private rawSection(name: string, indent: number) {
    const end = this.text.indexOf(`END_OF_${name}`, this.pos);
    const other = end < 0 ? -1 : this.text.slice(this.pos, end).search(/(?:\r\n|\n|\r)OBJECT [A-Z]/);
    this.leaf(K.LBrace, this.pos + 1);
    if (end >= 0 && other < 0) {
      this.leaf(K.Raw, end + 7 + name.length);
      this.closingBrace();
    } else {
      if (end >= 0) {
        this.far.add(this.pos); // the line of another object, somewhere before the mark, has decided this
      }
      this.unknownSection(indent);
    }
  }
  /** Kept as it is, up to the brace at the section's own indentation (FMT-023). */
  private unknownSection(indent: number) {
    const close = new RegExp(`(?:\\r\\n|\\n|\\r) {${indent}}\\}[ \\t]*(?=[\\r\\n]|$)`, 'g');
    close.lastIndex = this.pos;
    const found = close.exec(this.text);
    if (!found) {
      this.far.add(this.pos);
    }
    const end = found ? found.index : this.text.length;
    this.open(K.OpaqueBlock);
    this.leaf(K.Raw, end);
    this.close();
    this.closingBrace();
  }

  // ---- entries

  /** `column` is where the opening brace stands; the closing one stands below it (FMT-020). */
  private entries(section: string, isQuery: boolean, column: number) {
    let damaged = false;
    for (;;) {
      this.space();
      if (this.done || this.atObject()) {
        return;
      }
      if (this.char() === 125) {
        if (!this.isLeftOver(column)) {
          return;
        }
        if (!damaged) {
          this.problem('unexpected', this.pos, 1, '}');
        }
        this.open(K.NotUnderstood);
        this.leaf(K.Raw, this.pos + 1);
        this.close();
        continue;
      }
      damaged = true;
      if (this.char() === 123) {
        damaged = this.entry({ section, isQuery, inEntry: true }).hasProblem;
      } else if (at(SECTION_START, this.text, this.pos)) {
        return;
      } else {
        this.skipLines(() => {
          const c = this.text.charCodeAt(this.firstOnLine());
          return c === 123 || c === 125 || at(SECTION_START, this.text, this.pos) !== null || this.atObject();
        });
      }
    }
  }
  /** The brace of an entry that was damaged, and not the end of the section. */
  private isLeftOver(column: number) {
    if (!this.startsLineHere() || this.pos - this.lineStart() <= column) {
      return false;
    }
    let i = this.pos + 1;
    while (i < this.text.length && isSpace(this.text.charCodeAt(i))) {
      i++;
    }
    return this.text.charCodeAt(i) === 125 || this.atEntryStart(i);
  }
  private firstOnLine() {
    let i = this.pos;
    while (isBlank(this.text.charCodeAt(i))) {
      i++;
    }
    return i;
  }

  /** `}` with nothing after it on the line closes an entry. Others belong to a GUID or a text (FMT-043). */
  private closesEntry(i: number) {
    if (this.text.charCodeAt(i) !== 125) {
      return false;
    }
    let j = i + 1;
    while (j < this.text.length && isBlank(this.text.charCodeAt(j))) {
      j++;
    }
    return j >= this.text.length || isEol(this.text.charCodeAt(j));
  }
  /** The next entry has begun although this one was not closed. */
  private atEntryStart(i: number) {
    return this.text.charCodeAt(i) === 123 && at(ENTRY_START, this.text, i) !== null;
  }
  /** Number of problems when the current entry began, or -1 outside entries. */
  private entryFound = -1;
  /** A fault in the structure of an entry shifts everything after it: one mistake gives one error, the first. */
  private fault(...found: Parameters<Parser['problem']>) {
    if (this.entryFound < 0 || this.found === this.entryFound) {
      this.problem(...found);
    }
  }
  entry(context: Context): Green {
    this.context = context;
    const { text, entryFound: outer, found: before } = this;
    this.entryFound = before;
    const columns = context.isQuery && context.section === 'ELEMENTS' ? QUERY_COLUMNS : COLUMNS[context.section];
    this.open(K.Entry);
    this.leaf(K.LBrace, this.pos + 1);
    let closed = false;
    for (let n = 0; n < columns; n++) {
      this.blanks();
      let i = this.pos;
      while (i < text.length && text.charCodeAt(i) !== 59 && !this.closesEntry(i) && !isEol(text.charCodeAt(i))) {
        i++;
      }
      if (isEol(text.charCodeAt(i)) || i >= text.length) {
        // A list of fields may run over several lines; anything else is a broken entry.
        let j = i;
        while (j < text.length && isSpace(text.charCodeAt(j))) {
          j++;
        }
        if (
          j < text.length &&
          !this.atEntryStart(j) &&
          text.charCodeAt(j) !== 125 &&
          /^(?:KEYS|FIELDGROUPS)$/.test(context.section)
        ) {
          while (j < text.length && text.charCodeAt(j) !== 59 && !this.closesEntry(j)) {
            j++;
          }
          i = j;
        }
      }
      let end = i;
      const start = this.pos;
      while (end > this.pos && isSpace(text.charCodeAt(end - 1))) {
        end--;
      }
      if (n === columns - 1 && context.section === 'KEYS') {
        this.within(end, () => this.fieldList());
      } else if (n === 2 && context.section === 'FIELDGROUPS') {
        this.within(end, () => this.fieldList());
      } else if (end > this.pos) {
        this.leaf(K.Column, end);
      } else {
        this.missing();
      }
      if (n === 1 && context.section === 'MENUNODES' && !/^\[\{[^}]*\}\]$/.test(text.slice(start, end))) {
        this.fault('missing-token', end, 0, ';');
      }
      this.leaf(K.Whitespace, i);
      if (text.charCodeAt(i) === 59) {
        this.leaf(K.Semicolon, i + 1);
      } else {
        let j = i;
        while (j < text.length && isSpace(text.charCodeAt(j))) {
          j++;
        }
        closed = j >= text.length || text.charCodeAt(j) === 125 || this.atEntryStart(j);
        if (!closed || (n < columns - 1 && text.charCodeAt(j) === 125)) {
          this.fault('missing-token', end, 0, ';');
        }
        break;
      }
    }
    if (!closed) {
      this.properties(context);
    }
    this.space();
    if (this.closesEntry(this.pos)) {
      this.leaf(K.RBrace, this.pos + 1);
    } else {
      this.fault('missing-token', this.lastEnd(), 0, '}');
      this.missing();
    }
    this.entryFound = outer < 0 ? -1 : outer + this.found - before; // problems in the actions of a control are not problems of the control
    return this.close();
  }

  // ---- properties

  private properties(context: Context) {
    const { text } = this;
    for (;;) {
      this.space();
      if (this.done || this.char() === 125 || this.atObject()) {
        return;
      }
      if (context.inEntry && this.atEntryStart(this.pos)) {
        return;
      }
      if (at(SECTION_START, text, this.pos) && this.startsLineHere()) {
        return;
      }
      if (at(PROPERTY_START, text, this.pos)) {
        this.property(context);
      } else {
        // One gap, up to something that can be a property again.
        this.fault('unexpected', this.pos, 1, text.slice(this.pos, Math.min(this.pos + 20, this.lineEnd())));
        this.open(K.NotUnderstood);
        do {
          let i = this.pos;
          while (i < text.length && !isEol(text.charCodeAt(i)) && text.charCodeAt(i) !== 59 && !this.closesEntry(i)) {
            i++;
          }
          if (text.charCodeAt(i) === 59) {
            i++;
          }
          this.leaf(K.Raw, i);
          this.space();
        } while (
          !this.done &&
          this.char() !== 125 &&
          !at(PROPERTY_START, text, this.pos) &&
          !this.atObject() &&
          !(context.inEntry && this.atEntryStart(this.pos)) &&
          !at(SECTION_START, text, this.pos)
        );
        this.close();
      }
    }
  }
  property(context: Context) {
    this.context = context;
    const { text } = this;
    this.open(K.Property);
    const name = at(PROPERTY_START, text, this.pos)![0].slice(0, -1);
    this.leaf(K.PropertyName, this.pos + name.length);
    this.leaf(K.Eq, this.pos + 1);
    let first = this.pos;
    while (isSpace(text.charCodeAt(first))) {
      first++;
    }

    const code = /^(?:VAR|BEGIN)\b/i.test(text.slice(first, first + 6));
    if (
      (isTriggerName(name) && code) ||
      (isTriggerSpelling(name) && text.charCodeAt(first) !== 59 && text.charCodeAt(first) !== 125)
    ) {
      this.trigger();
    } else if (name === 'ActionList' && text.startsWith('ACTIONS', first)) {
      this.space();
      this.open(K.ActionList);
      this.leaf(K.SectionName, this.pos + 7);
      this.space();
      if (this.char() === 123) {
        const column = this.pos - this.lineStart();
        this.leaf(K.LBrace, this.pos + 1);
        this.entries('ACTIONS', false, column);
        this.closingBrace();
      }
      this.close();
      this.blanks();
      if (this.char() === 59) {
        this.leaf(K.Semicolon, this.pos + 1);
      }
    } else {
      this.value(name, context.inEntry);
    }
    this.close();
  }
  private trigger() {
    this.start();
    this.inProperty = true;
    this.open(K.TriggerBody);
    this.localsAndBody();
    this.close();
    this.inProperty = false;
    this.lookedThrough();
    this.leave();
  }
  /** Finds the end of a value (FMT-030, FMT-031), then reads it by kind. */
  private value(name: string, inEntry: boolean) {
    const { text } = this;
    this.blanks();
    let open = false; // a '[' without its ']'
    if (this.char() === 91) {
      const end = this.closingBracket(this.pos, inEntry);
      if (end >= 0) {
        this.leaf(K.LBracket, this.pos + 1);
        this.within(end, () => this.content(name));
        this.leaf(K.RBracket, end + 1);
        this.blanks();
        if (this.char() === 59) {
          this.leaf(K.Semicolon, this.pos + 1);
        }
        return;
      }
      const semicolon = text.indexOf(';', this.pos);
      const bracket = text.indexOf(']', this.pos);
      open = bracket < 0 || bracket > semicolon;
    }
    const from = this.pos;
    const plain = valueKind(name) === 'plain';
    let i = from;
    while (i < text.length && (text.charCodeAt(i) !== 59 || (open && !this.endsBracketless(i)))) {
      if (inEntry ? this.closesEntry(i) : text.charCodeAt(i) === 125 && this.onlyOnLine(i)) {
        break;
      }
      if (isEol(text.charCodeAt(i))) {
        // an unfinished line must not take the next one with it
        let j = i;
        while (j < text.length && isSpace(text.charCodeAt(j))) {
          j++;
        }
        if (inEntry && this.atEntryStart(j)) {
          break;
        }
        const next = at(PROPERTY_START, text, j)?.[0].slice(0, -1);
        if (
          next &&
          !next.includes(' ') &&
          (plain ? /^[A-Z]/.test(next) : isTriggerSpelling(next) || valueKind(next) !== 'plain') &&
          !this.goesOn(from, i)
        ) {
          break;
        }
      }
      i++;
    }
    let end = i;
    while (end > this.pos && isSpace(text.charCodeAt(end - 1))) {
      end--;
    }
    if (open) {
      this.leaf(K.LBracket, this.pos + 1);
    }
    this.within(end, () => this.content(name));
    if (open) {
      this.fault('missing-token', this.pos, 0, ']');
      this.missing();
    }
    if (text.charCodeAt(i) === 59) {
      this.leaf(K.Whitespace, i);
      this.leaf(K.Semicolon, i + 1);
    } else if (!open && (!inEntry || !this.closesEntry(i))) {
      let next = i;
      while (next < text.length && isSpace(text.charCodeAt(next))) {
        next++;
      }
      if (!inEntry || !this.atEntryStart(next)) {
        this.fault('missing-token', this.pos, 0, ';'); // else its entry says that '}' is missing
      }
    }
  }
  /** Lists and filters run over several lines; the next line may begin with a field that is called like a property. */
  private goesOn(from: number, to: number) {
    const value = this.text.slice(from, to).trimEnd();
    if (GOES_ON.test(value)) {
      return true;
    }
    let depth = 0;
    for (let i = 0; i < value.length; i++) {
      const c = value.charCodeAt(i);
      if (c === 40) {
        depth++;
      } else if (c === 41) {
        depth--;
      }
    }
    return depth > 0;
  }
  /** This ';' ends a value whose ']' is missing: the line ends too, and no other language follows. */
  private endsBracketless(i: number) {
    let j = i + 1;
    while (isBlank(this.text.charCodeAt(j))) {
      j++;
    }
    return (j >= this.text.length || isEol(this.text.charCodeAt(j))) && !at(LANGUAGE_START, this.text, j);
  }
  private onlyOnLine(i: number) {
    let j = i - 1;
    while (j >= 0 && isBlank(this.text.charCodeAt(j))) {
      j--;
    }
    return (j < 0 || isEol(this.text.charCodeAt(j))) && this.closesEntry(i);
  }
  /** The last search for a bracket that found none, and where it stopped. From a later start it would stop there too. */
  private noBracket = { from: 0, to: -1, inEntry: false };
  /** The bracket that ends a value. Texts may contain brackets, and they need not balance. */
  private closingBracket(from: number, inEntry: boolean): number {
    const { text } = this;
    const none = this.noBracket;
    if (inEntry === none.inEntry && from >= none.from && from < none.to - 10) {
      this.far.add(from);
      return -1;
    } // 10: how far the search looks back
    let depth = 0;
    let fallback = -1;
    let i = from;
    for (; i < text.length; i++) {
      const c = text.charCodeAt(i);
      if (c === 91) {
        depth++;
      } else if (c === 93) {
        depth--;
        let j = i + 1;
        while (isBlank(text.charCodeAt(j))) {
          j++;
        }
        const ends =
          text.charCodeAt(j) === 59
            ? isEol(text.charCodeAt(j + 1)) || j + 1 >= text.length || isBlank(text.charCodeAt(j + 1))
            : this.closesEntry(j);
        if (!ends) {
          continue;
        }
        if (depth <= 0 || !at(LANGUAGE_START, text, j + 1)) {
          return i;
        }
        if (fallback < 0) {
          fallback = i;
        }
      } else if (c === 125 || isEol(c)) {
        // it must not take the bracket of a later entry or property
        if (c === 125 && this.onlyOnLine(i)) {
          break;
        }
        if (c === 125 && !(inEntry && this.closesEntry(i))) {
          continue;
        }
        let j = i + 1;
        while (j < text.length && isSpace(text.charCodeAt(j))) {
          j++;
        }
        if (inEntry && this.atEntryStart(j)) {
          break;
        }
        if (c === 125 && (j >= text.length || text.charCodeAt(j) === 125)) {
          break;
        }
        if (c !== 125 && /;[ \t]*$/.test(text.slice(Math.max(from, i - 10), i))) {
          const next = at(PROPERTY_START, text, j)?.[0].slice(0, -1);
          if (next && !next.includes(' ') && (isTriggerSpelling(next) || valueKind(next) !== 'plain')) {
            break;
          }
        }
      }
    }
    if (fallback < 0) {
      this.noBracket = { from, to: i, inEntry };
    }
    this.far.add(from);
    return fallback;
  }
  /** Reads up to `end` and leaves nothing behind: what a grammar did not take becomes a gap. */
  private within(end: number, read: () => void) {
    const limit = this.limit;
    this.limit = end;
    const found = this.found;
    read();
    if (this.pos < end) {
      if (this.found === found) {
        this.fault('unexpected', this.pos, 1, this.text.slice(this.pos, Math.min(end, this.pos + 20)));
      }
      this.open(K.NotUnderstood);
      this.leaf(K.Raw, end);
      this.close();
    }
    this.limit = limit;
    this.leave();
  }

  // ---- the small languages of chapter 08. Each reads from `pos` to `limit`.

  private content(name: string) {
    if (this.pos >= this.limit) {
      return;
    }
    switch (valueKind(name)) {
      case 'languages':
        this.languages();
        break;
      case 'options':
        this.options();
        break;
      case 'expression':
        this.expressionValue();
        break;
      case 'object':
        this.objectReference();
        break;
      case 'fields':
        this.fieldList();
        break;
      case 'formula':
        this.formula();
        break;
      case 'relation':
        this.relation();
        break;
      case 'view':
        this.view();
        break;
      case 'filters':
        this.open(K.FilterList);
        this.filters();
        this.close();
        break;
      case 'link':
        this.open(K.Link);
        this.filters(true);
        this.close();
        break;
      case 'permissions':
        this.permissions();
        break;
      case 'sourceField':
        this.sourceField();
        break;
      case 'element':
        this.open(K.ElementReference);
        this.leaf(K.Name, this.limit);
        this.close();
        break;
      default:
        this.leaf(K.Text, this.limit);
    }
  }
  private find(char: string, from = this.pos) {
    const i = this.text.indexOf(char, from);
    return i < 0 || i > this.limit ? this.limit : i;
  }
  /** The end of the last thing before `pos` that is not space. */
  private lastEnd() {
    let i = this.pos;
    while (i > 0 && isSpace(this.text.charCodeAt(i - 1))) {
      i--;
    }
    return i;
  }
  private trimmed(end: number) {
    while (end > this.pos && isSpace(this.text.charCodeAt(end - 1))) {
      end--;
    }
    return end;
  }

  private languages() {
    this.open(K.LanguageList);
    while (this.pos < this.limit) {
      this.within0(this.limit);
      this.open(K.LanguageText);
      if (at(LANGUAGE_START, this.text, this.pos)) {
        this.leaf(K.LangCode, this.pos + 3);
        this.leaf(K.Eq, this.pos + 1);
      }
      let end = this.pos;
      for (;;) {
        // A text in quotes may contain ';' (DCL-011).
        if (end === this.pos && this.text.charCodeAt(end) === 34) {
          let q = end + 1;
          while (q < this.limit && (this.text.charCodeAt(q) !== 34 || this.text.charCodeAt(q + 1) === 34)) {
            q += this.text.charCodeAt(q) === 34 ? 2 : 1;
          }
          if (q < this.limit) {
            end = q + 1;
          }
        }
        end = this.find(';', end);
        if (end >= this.limit || at(LANGUAGE_START, this.text, end + 1)) {
          break;
        }
        end++;
      }
      this.leaf(K.Text, end);
      if (this.pos < this.limit) {
        this.leaf(K.Semicolon, this.pos + 1);
      }
      this.close();
    }
    this.close();
  }
  /** Space inside a value. */
  private within0(limit: number) {
    let i = this.pos;
    while (i < limit && isSpace(this.text.charCodeAt(i))) {
      i++;
    }
    this.leaf(K.Whitespace, i);
  }
  /** PRP-054: every comma counts, blanks are names. */
  private options() {
    this.open(K.OptionList);
    for (;;) {
      this.open(K.OptionMember);
      let end = this.pos;
      if (this.text.charCodeAt(end) === 34) {
        const q = this.find('"', end + 1);
        if (q < this.limit) {
          end = q;
        }
      }
      this.leaf(K.Name, this.find(',', end));
      this.close();
      if (this.pos >= this.limit) {
        break;
      }
      this.leaf(K.Comma, this.pos + 1);
    }
    this.close();
  }
  private expressionValue() {
    if (/^(?:Yes|No)$/i.test(this.text.slice(this.pos, this.limit))) {
      this.leaf(K.Text, this.limit);
      return;
    }
    this.start();
    this.open(K.ExpressionValue);
    this.expression();
    if (this.t !== K.EOF) {
      this.report('unexpected', this.ts, this.te - this.ts, this.tokenText());
      this.open(K.NotUnderstood);
      while ((this.t as number) !== K.EOF) {
        this.bump();
      }
      this.close();
    }
    this.flush();
    this.close();
    this.leave();
  }
  /** `Table18`, `Page 21`, `18` or a name (PRP-001, PRP-005). */
  private objectReference() {
    this.open(K.ObjectReference);
    const m = /^(Table|Page|Report|Codeunit|Query|XMLport|Form|Dataport)?([ \t]*)(\d+)$/i.exec(
      this.text.slice(this.pos, this.limit),
    );
    if (m) {
      this.leaf(K.Word, this.pos + (m[1]?.length ?? 0));
      this.leaf(K.Whitespace, this.pos + m[2].length);
      this.leaf(K.Integer, this.limit);
    } else {
      const typed = /^(Table|Page|Report|Codeunit|Query|XMLport)[ \t]+(?=\S)/i.exec(
        this.text.slice(this.pos, this.limit),
      );
      if (typed) {
        this.leaf(K.Word, this.pos + typed[1].length);
        this.within0(this.limit);
      }
      this.leaf(K.Name, this.limit);
    }
    this.close();
  }
  private fieldList() {
    this.open(K.FieldList);
    while (this.pos < this.limit) {
      this.within0(this.limit);
      const end = this.find(',');
      const name = this.trimmed(end);
      if (name > this.pos) {
        this.open(K.FieldReference);
        this.leaf(K.Name, name);
        this.close();
      }
      this.leaf(K.Whitespace, end);
      if (this.pos < this.limit) {
        this.leaf(K.Comma, this.pos + 1);
      }
    }
    this.close();
  }

  private word(re: RegExp): boolean {
    const m = at(re, this.text, this.pos);
    if (!m || re.lastIndex > this.limit) {
      return false;
    }
    this.leaf(K.Word, this.pos + m[0].length);
    return true;
  }
  private symbol(char: string, kind: number): boolean {
    this.within0(this.limit);
    if (this.pos >= this.limit || this.text[this.pos] !== char) {
      return false;
    }
    this.leaf(kind, this.pos + 1);
    return true;
  }
  private closeParenthesis() {
    if (this.symbol(')', K.RParen)) {
      return;
    }
    this.fault('missing-token', this.lastEnd(), 0, ')');
    this.missing();
  }
  /** `Sum("Cust. Ledger Entry".Amount WHERE (…))` (PRP-010) */
  private formula() {
    this.open(K.CalcFormula);
    if (this.text[this.pos] === '-') {
      this.leaf(K.Minus, this.pos + 1);
    }
    if (this.word(/(?:Exist|Sum|Average|Count|Min|Max|Lookup)(?=\s*\()/iy) && this.symbol('(', K.LParen)) {
      this.target(true);
      this.closeParenthesis();
    }
    this.close();
  }
  /** `IF (…) Target ELSE …` (PRP-011) */
  private relation() {
    this.open(K.TableRelation);
    while (this.pos < this.limit) {
      const from = this.pos;
      this.within0(this.limit);
      if (this.word(/IF(?=\s*\()/iy)) {
        this.symbol('(', K.LParen);
        this.filters();
        this.closeParenthesis();
        this.within0(this.limit);
      }
      this.target(false);
      this.within0(this.limit);
      if (!this.word(/ELSE\b/iy)) {
        break;
      }
      if (this.pos === from) {
        break;
      }
    }
    this.close();
  }
  private target(inFormula: boolean) {
    this.within0(this.limit);
    const from = this.pos;
    const found = this.found;
    this.open(K.RelationTarget);
    this.open(K.TableReference);
    this.nameUntil(/\.|\s+WHERE\s*\(|\s+ELSE\b/gi, inFormula);
    this.close();
    if (this.text[this.pos] === '.' && this.pos < this.limit) {
      this.leaf(K.Dot, this.pos + 1);
      this.open(K.FieldReference);
      this.nameUntil(/\s+WHERE\s*\(|\s+ELSE\b/gi, inFormula);
      this.close();
    }
    if (this.found === found && CONDITION.test(this.text.slice(from, this.pos))) {
      this.fault('missing-token', from, 0, '('); // a condition read as a name
    }
    this.within0(this.limit);
    this.where();
    this.close();
  }
  /** A name in quotes, or everything up to `stop`: names contain spaces, dots and brackets (PRP-002, PRP-006, PRP-008). */
  private nameUntil(stop: RegExp, inFormula: boolean) {
    if (this.text.charCodeAt(this.pos) === 34) {
      const q = this.find('"', this.pos + 1);
      if (q < this.limit) {
        this.leaf(K.QuotedIdent, q + 1);
        return;
      }
    }
    stop.lastIndex = this.pos;
    const m = stop.exec(this.text);
    let end = m && m.index < this.limit ? m.index : this.limit;
    if (end === this.limit && inFormula && this.text.charCodeAt(end - 1) === 41) {
      end--;
    }
    this.leaf(K.Name, this.trimmed(end));
  }
  private where() {
    if (!this.word(/WHERE(?=\s*\()/iy)) {
      return;
    }
    this.symbol('(', K.LParen);
    this.filters();
    this.closeParenthesis();
  }
  /** `Field=FIELD(Field),Field=CONST(…)`, or `Field=DataItem.Field` in a query (PRP-030, PRP-031). */
  private filters(isLink = false) {
    while (this.pos < this.limit) {
      this.within0(this.limit);
      FILTER_VALUE.lastIndex = this.pos;
      const m = FILTER_VALUE.exec(this.text);
      const plain = this.find('=');
      const comma = this.find(',');
      if (plain >= this.limit) {
        return;
      }
      this.open(K.Filter);
      if (!m || m.index >= this.limit || (plain < m.index && comma < m.index)) {
        this.fieldName(plain);
        this.leaf(K.Eq, this.pos + 1);
        this.within0(this.limit);
        // Only a link names a field this way, and always with its owner; elsewhere it is `CONST` without its parenthesis.
        if (!isLink || this.find('.') >= comma) {
          this.fault('missing-token', this.pos, 0, '(');
        }
        this.linkedField(comma);
      } else {
        if (CONDITION.test(this.text.slice(this.pos, m.index))) {
          this.fault('missing-token', this.pos, 0, '(');
        }
        this.fieldName(m.index);
        this.leaf(K.Eq, this.pos + 1);
        this.within0(this.limit);
        this.leaf(K.Word, this.pos + m[1].length);
        this.symbol('(', K.LParen);
        const end = this.argumentEnd(this.pos);
        if (m[1].toUpperCase() === 'FIELD') {
          this.fieldArgument(end);
        } else {
          this.leaf(K.Text, end);
        }
        this.closeParenthesis();
      }
      this.close();
      if (!this.symbol(',', K.Comma)) {
        return;
      }
    }
  }
  private fieldName(end: number) {
    this.open(K.FieldReference);
    this.leaf(K.Name, this.trimmed(end));
    this.close();
    this.leaf(K.Whitespace, end);
  }
  private linkedField(end: number) {
    const quote = this.text.charCodeAt(this.pos) === 34 ? this.find('"', this.pos + 1) + 1 : this.pos;
    const dot = this.find('.', quote);
    if (dot < end) {
      this.open(K.ElementReference);
      this.leaf(quote > this.pos ? K.QuotedIdent : K.Name, dot);
      this.close();
      this.leaf(K.Dot, dot + 1);
    }
    this.open(K.FieldReference);
    this.leaf(this.text.charCodeAt(this.pos) === 34 ? K.QuotedIdent : K.Name, this.trimmed(end));
    this.close();
  }
  /** `FIELD(UPPERLIMIT(Date Filter))`, `FIELD(FILTER(Totaling))` */
  private fieldArgument(end: number) {
    const m = /^(UPPERLIMIT|FILTER)\s*\(/i.exec(this.text.slice(this.pos, end));
    if (m && this.text.charCodeAt(end - 1) === 41) {
      this.leaf(K.Word, this.pos + m[1].length);
      this.symbol('(', K.LParen);
      this.fieldArgument(end - 1);
      this.leaf(K.RParen, end);
    } else {
      this.fieldName(end);
    }
  }
  /**
   * The bracket that ends `CONST(…`. Names were cut after 30 characters and may hold an open bracket (PRP-006),
   * so what follows counts for more than the balance.
   */
  private argumentEnd(from: number): number {
    const { text, limit } = this;
    let depth = 0;
    let last = -1;
    for (let i = from; i < limit; i++) {
      const c = text.charCodeAt(i);
      if (c === 40) {
        depth++;
      } else if (c === 41) {
        let j = i + 1;
        while (j < limit && isSpace(text.charCodeAt(j))) {
          j++;
        }
        if (depth === 0) {
          return i;
        }
        if (text.charCodeAt(j) === 44) {
          const f = at(FILTER_KEYWORD, text, j + 1);
          if (f && FILTER_KEYWORD.lastIndex <= limit) {
            return i;
          }
        }
        depth--;
        last = i;
      }
    }
    // Unbalanced to the end: the outer bracket, if there is one, is the last.
    if (last >= 0) {
      const e = at(END_OF_FORMULA, text.slice(0, limit), last);
      if (e) {
        const inner = text.lastIndexOf(')', last - 1);
        return inner > from ? inner : last;
      }
    }
    return limit;
  }
  private view() {
    this.open(K.View);
    if (this.word(/SORTING(?=\s*\()/iy)) {
      this.openAt(this.mark() - 1, K.Sorting);
      this.symbol('(', K.LParen);
      let end = this.argumentEnd(this.pos);
      const next = /\)\s*(?:ORDER\s*\(|WHERE\s*\()/gi;
      next.lastIndex = this.pos;
      const m = next.exec(this.text);
      if (m && m.index < this.limit) {
        end = m.index;
      }
      const limit = this.limit;
      this.limit = end;
      this.fieldList();
      this.limit = limit;
      this.closeParenthesis();
      this.close();
      this.within0(this.limit);
    }
    if (this.word(/ORDER(?=\s*\()/iy)) {
      this.openAt(this.mark() - 1, K.Order);
      this.symbol('(', K.LParen);
      this.word(/Ascending|Descending/iy);
      this.closeParenthesis();
      this.close();
      this.within0(this.limit);
    }
    this.where();
    this.close();
  }
  /** `TableData 17=rimd,TableData 21=r` (PRP-050) */
  private permissions() {
    this.open(K.Permissions);
    while (this.pos < this.limit) {
      this.within0(this.limit);
      const m = at(
        /(TableData|Table|Page|Report|Codeunit|Query|XMLport|System)(\s+)([^=,]+?)\s*=\s*([rimdx]+)/iy,
        this.text,
        this.pos,
      );
      if (!m) {
        break;
      }
      this.open(K.Permission);
      this.leaf(K.Word, this.pos + m[1].length);
      this.leaf(K.Whitespace, this.pos + m[2].length);
      this.leaf(/^\d+$/.test(m[3]) ? K.Integer : K.Name, this.pos + m[3].length);
      this.within0(this.limit);
      this.leaf(K.Eq, this.pos + 1);
      this.within0(this.limit);
      this.leaf(K.Text, this.pos + m[4].length);
      this.close();
      if (!this.symbol(',', K.Comma)) {
        break;
      }
    }
    this.close();
  }
  /** `Sales Header::Sell-to Customer No.` (PRP-033) */
  private sourceField() {
    this.open(K.SourceField);
    const i = this.find('::');
    if (i < this.limit) {
      this.open(K.ElementReference);
      this.leaf(K.Name, i);
      this.close();
      this.leaf(K.ColonColon, i + 2);
    }
    this.open(K.FieldReference);
    this.leaf(K.Name, this.limit);
    this.close();
    this.close();
  }

  // ---- reading one part again

  /** Reads the single function, entry, property, section or documentation that starts at `pos`. */
  part(kind: number, context: Context): Green {
    this.leave();
    this.context = context;
    if (kind === K.VarSection) {
      this.inProperty = false;
      this.start();
      this.varSection();
    } else if (kind === K.Entry) {
      this.entry(context);
    } else if (kind === K.Section) {
      this.section(context.section, context.isQuery);
    } else if (kind === K.DocumentationTrigger) {
      this.inProperty = false;
      this.start();
      this.documentationOrFunction(false);
    } else if (kind === K.Property) {
      this.entryFound = context.inEntry ? 0 : -1;
      this.property(context);
    } else {
      this.inProperty = false;
      this.start();
      this.documentationOrFunction(true);
    }
    return this.take();
  }
  /** Reads code that somebody is still writing: a block, or the expression of a property. It ends anywhere. */
  fragment(kind: number): Green {
    this.start();
    if (kind === K.Block) {
      this.block();
    } else {
      this.open(K.ExpressionValue);
      this.expression();
      this.close();
    }
    return this.take();
  }
  /** Reads the declarations from `pos` up to one that `known` recognises; null if there is none. The result only holds them together. */
  run(known: (at: number) => boolean): Green | null {
    this.leave();
    this.inProperty = false;
    this.open(K.Section);
    if (!this.declarations(known)) {
      return null;
    }
    this.close();
    return this.take();
  }
}
