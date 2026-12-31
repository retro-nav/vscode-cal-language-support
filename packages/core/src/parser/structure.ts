import { LEFT_BRACE, LEFT_BRACKET, RIGHT_BRACE, RIGHT_BRACKET, isBlank, isDigit, trimEnd } from '../text/chars.ts';
import { COLUMNS, type Context } from './columns.ts';
import { EntryParser } from './entries.ts';
import type { Green } from '../syntax/green.ts';
import { SyntaxKind } from '../syntax/kinds.ts';
import { sectionNameAt, startsObject } from './landmarks.ts';
import { foldCase } from '../text/fold-case.ts';

export { COLUMNS, type Context, QUERY_COLUMNS } from './columns.ts';

const PROPERTY_SECTIONS = new Set(['OBJECT-PROPERTIES', 'PROPERTIES']);
const REQUEST_SECTIONS = new Set(['REQUESTPAGE', 'REQUESTFORM']);
/** Embedded layouts hold no C/AL and are not read (FMT-022). */
export const LAYOUT_SECTIONS = new Set(['RDLDATA', 'WORDLAYOUT']);
export const layoutEnd = (section: string) => `END_OF_${section}`;
/** Objects of older versions, which are kept as they are. */
const OPAQUE_TYPE = /^(form|dataport)$/i;
/** Lines between two objects, where the rest of an unknown object ends (FMT-013). */
const OBJECT_END = /(?:\r\n|\n|\r)\}/g;
const OBJECT_ON_NEW_LINE = /(?:\r\n|\n|\r)OBJECT [A-Z]/;

/** Objects and their sections: chapter 01 of the specification. */
export class Parser extends EntryParser {
  document(): Green {
    this.stop();
    this.open(SyntaxKind.Document);
    this.space();
    while (!this.atTextEnd()) {
      if (startsObject(this.text, this.pos)) {
        this.object();
      } else {
        this.skipLinesUntil(() => startsObject(this.text, this.pos));
      }
      this.space();
    }
    this.close();
    return this.take();
  }

  private object() {
    this.open(SyntaxKind.ObjectDecl);
    const type = this.objectHeader();
    this.space();
    if (this.currentChar() !== LEFT_BRACE) {
      this.problem('missing-token', this.pos, 0, '{');
    } else if (OPAQUE_TYPE.test(type)) {
      this.opaqueObject();
    } else {
      this.leaf(SyntaxKind.LBrace, this.pos + 1);
      this.sections(foldCase(type) === 'query');
      this.closingBrace();
    }
    this.close();
  }
  /** Returns the type of the object, as it is written. */
  private objectHeader(): string {
    const { text } = this;
    let end = trimEnd(text, this.pos, this.currentLineEnd());
    this.open(SyntaxKind.ObjectHeader);
    this.leaf(SyntaxKind.Word, this.pos + 'OBJECT'.length);
    this.blanks();
    // FMT-012: only a pair of brackets around everything is not part of the name
    const isInBrackets = this.currentChar() === LEFT_BRACKET && text.charCodeAt(end - 1) === RIGHT_BRACKET;
    if (isInBrackets) {
      this.leaf(SyntaxKind.LBracket, this.pos + 1);
      this.blanks();
      end = trimEnd(text, this.pos, end - 1);
    }
    const type = this.objectType(end);
    this.blanks();
    this.objectNumber();
    this.blanks();
    this.leaf(SyntaxKind.ObjectName, end);
    if (isInBrackets) {
      this.blanks();
      this.leaf(SyntaxKind.RBracket, this.pos + 1);
    }
    this.blanks();
    this.close();
    return type;
  }
  private objectType(headerEnd: number): string {
    const start = this.pos;
    let at = start;
    while (at < headerEnd && !isBlank(this.text.charCodeAt(at))) {
      at++;
    }
    this.leaf(SyntaxKind.Word, at);
    return this.text.slice(start, at);
  }
  private objectNumber() {
    let at = this.pos;
    while (isDigit(this.text.charCodeAt(at))) {
      at++;
    }
    this.leaf(SyntaxKind.Integer, at);
  }
  private opaqueObject() {
    OBJECT_END.lastIndex = this.pos;
    const isClosed = OBJECT_END.test(this.text);
    if (!isClosed) {
      this.farSearches.add(this.pos);
    }
    this.wrapped(SyntaxKind.OpaqueBlock, SyntaxKind.Raw, isClosed ? OBJECT_END.lastIndex : this.text.length);
  }

  private sections(isQuery: boolean) {
    for (;;) {
      this.space();
      if (this.atTextEnd() || this.currentChar() === RIGHT_BRACE || this.atObject()) {
        return;
      }
      const name = sectionNameAt(this.text, this.pos);
      if (name) {
        this.section(name, isQuery);
      } else {
        this.skipLinesUntil(() => this.sectionsCanGoOn());
      }
    }
  }
  private sectionsCanGoOn(): boolean {
    const isBraceInFirstColumn = this.currentChar() === RIGHT_BRACE && this.currentColumn() === 0;
    return this.atSection() || isBraceInFirstColumn || this.atObject();
  }
  private section(name: string, isQuery: boolean) {
    const indent = this.currentColumn();
    this.open(SyntaxKind.Section);
    this.leaf(SyntaxKind.SectionName, this.pos + name.length);
    this.space();
    if (LAYOUT_SECTIONS.has(name)) {
      this.layoutSection(name, indent);
    } else {
      const column = this.currentColumn();
      this.leaf(SyntaxKind.LBrace, this.pos + 1);
      if (this.sectionContent(name, isQuery, column)) {
        this.closingBrace();
      } else {
        this.unknownSection(indent);
      }
    }
    this.close();
  }
  /** False when nothing is known about this section. */
  private sectionContent(name: string, isQuery: boolean, column: number): boolean {
    if (name === 'CODE') {
      this.inProperty = false;
      this.codeSection();
      this.endCode();
    } else if (PROPERTY_SECTIONS.has(name)) {
      this.properties({ section: name, isQuery, inEntry: false });
    } else if (REQUEST_SECTIONS.has(name)) {
      this.sections(isQuery);
    } else if (name in COLUMNS) {
      this.entries(name, isQuery, column);
    } else {
      return false;
    }
    return true;
  }
  private layoutSection(name: string, indent: number) {
    const mark = layoutEnd(name);
    const end = this.text.indexOf(mark, this.pos);
    const isClosed = end >= 0 && !OBJECT_ON_NEW_LINE.test(this.text.slice(this.pos, end));
    this.leaf(SyntaxKind.LBrace, this.pos + 1);
    if (isClosed) {
      this.leaf(SyntaxKind.Raw, end + mark.length);
      this.closingBrace();
      return;
    }
    if (end >= 0) {
      this.farSearches.add(this.pos); // the line of another object, somewhere before the mark, has decided this
    }
    this.unknownSection(indent);
  }
  /** Kept as it is, up to the brace at the section's own indentation (FMT-023). */
  private unknownSection(indent: number) {
    const closingBrace = new RegExp(`(?:\\r\\n|\\n|\\r) {${indent}}\\}[ \\t]*(?=[\\r\\n]|$)`, 'g');
    closingBrace.lastIndex = this.pos;
    const found = closingBrace.exec(this.text);
    if (!found) {
      this.farSearches.add(this.pos);
    }
    this.wrapped(SyntaxKind.OpaqueBlock, SyntaxKind.Raw, found ? found.index : this.text.length);
    this.closingBrace();
  }

  /** Reads the single function, entry, property, section or documentation that starts at `pos`. */
  part(kind: number, context: Context): Green {
    this.stop();
    switch (kind) {
      case SyntaxKind.Entry:
        this.entry(context);
        break;
      case SyntaxKind.Property:
        this.problemsBeforeEntry = context.inEntry ? 0 : -1;
        this.property(context);
        break;
      case SyntaxKind.Section:
        this.section(context.section, context.isQuery);
        break;
      case SyntaxKind.VarSection:
        this.start();
        this.varSection();
        break;
      default:
        this.start();
        this.documentationOrFunction(kind !== SyntaxKind.DocumentationTrigger);
    }
    return this.take();
  }
  /** Reads code that somebody is still writing: a block, or the expression of a property. It ends anywhere. */
  fragment(kind: number): Green {
    this.start();
    if (kind === SyntaxKind.Block) {
      this.block();
    } else {
      this.open(SyntaxKind.ExpressionValue);
      this.expression();
      this.close();
    }
    return this.take();
  }
  /** Reads the declarations from `pos` up to one that `isKnown` recognises; null if there is none. The result only holds them together. */
  run(isKnown: (at: number) => boolean): Green | null {
    this.stop();
    this.open(SyntaxKind.Section);
    if (!this.declarationsUntil(isKnown)) {
      return null;
    }
    this.close();
    return this.take();
  }
}
