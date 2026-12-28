import {
  LEFT_BRACKET,
  LEFT_PARENTHESIS,
  RIGHT_BRACE,
  RIGHT_BRACKET,
  RIGHT_PARENTHESIS,
  SEMICOLON,
  endsLine,
  isBlank,
  isEol,
  skipBlanks,
  skipSpace,
  trimEnd,
} from '../text/chars.ts';
import { SyntaxKind } from '../syntax/kinds.ts';
import {
  closesEntry,
  findNext,
  isBraceAlone,
  isKnownProperty,
  propertyNameAt,
  startsEntry,
  startsLanguage,
} from './landmarks.ts';
import { valueKind } from './property-kinds.ts';
import { RelationParser } from './relations.ts';

/** A line that cannot be the last one of a value. */
const GOES_ON = /(?:[,(=+*/<>:[-]|\b(?:AND|OR|XOR|NOT|DIV|MOD|IN|IF|ELSE|WHERE))$/i;
const SEMICOLON_AT_LINE_END = /;[ \t]*$/;
const MAY_END_VALUE = /[;}\r\n]/g;
const COUNTS_FOR_BRACKETS = /[[\]}\r\n]/g;
/** How far the search for a bracket looks back from the end of a line. */
const LOOK_BACK = 10;
const NOT_FOUND = -1;

interface ValueContext {
  readonly name: string;
  readonly inEntry: boolean;
  /** It begins with a '[' that has no ']'. */
  readonly lacksBracket: boolean;
}

/** The value of a property: where it ends (FMT-030, FMT-031), and which small language it is written in. */
export class PropertyValueParser extends RelationParser {
  /** The last search for a bracket that found none, and where it stopped. From a later start it would stop there too. */
  private bracketlessSearch = { from: 0, to: NOT_FOUND, inEntry: false };

  protected value(name: string, inEntry: boolean) {
    this.blanks();
    const startsWithBracket = this.currentChar() === LEFT_BRACKET;
    const bracket = startsWithBracket ? this.closingBracket(this.pos, inEntry) : NOT_FOUND;
    if (bracket === NOT_FOUND) {
      this.valueWithoutBrackets({ name, inEntry, lacksBracket: startsWithBracket && this.lacksBracket() });
    } else {
      this.valueInBrackets(name, bracket);
    }
  }
  private valueInBrackets(name: string, end: number) {
    this.leaf(SyntaxKind.LBracket, this.pos + 1);
    this.readUpTo(end, () => this.content(name));
    this.leaf(SyntaxKind.RBracket, end + 1);
    this.blanks();
    if (this.currentChar() === SEMICOLON) {
      this.leaf(SyntaxKind.Semicolon, this.pos + 1);
    }
  }
  private lacksBracket(): boolean {
    const semicolon = this.text.indexOf(';', this.pos);
    const bracket = this.text.indexOf(']', this.pos);
    return bracket < 0 || bracket > semicolon;
  }
  private valueWithoutBrackets(context: ValueContext) {
    const { text } = this;
    const { name, inEntry, lacksBracket } = context;
    const end = this.valueEnd(context);
    const contentEnd = trimEnd(text, this.pos, end);
    if (lacksBracket) {
      this.leaf(SyntaxKind.LBracket, this.pos + 1);
    }
    this.readUpTo(contentEnd, () => this.content(name));
    if (lacksBracket) {
      this.fault('missing-token', this.pos, 0, ']');
      this.missing();
    }
    if (text.charCodeAt(end) === SEMICOLON) {
      this.leaf(SyntaxKind.Whitespace, end);
      this.leaf(SyntaxKind.Semicolon, end + 1);
    } else if (!lacksBracket && !(inEntry && this.entryEndsBehind(end))) {
      this.fault('missing-token', this.pos, 0, ';');
    }
  }
  /** Then a ';' is not missing here: either none is needed, or the entry says that its '}' is missing. */
  private entryEndsBehind(end: number): boolean {
    return closesEntry(this.text, end) || startsEntry(this.text, skipSpace(this.text, end));
  }

  private valueEnd(context: ValueContext): number {
    const { text, pos: start } = this;
    let at = findNext(MAY_END_VALUE, text, start);
    while (at < text.length && !this.endsValue(start, at, context)) {
      at = findNext(MAY_END_VALUE, text, at + 1);
    }
    return at;
  }
  private endsValue(start: number, at: number, context: ValueContext): boolean {
    const { text } = this;
    const code = text.charCodeAt(at);
    if (code === SEMICOLON) {
      return !context.lacksBracket || this.endsBracketless(at);
    }
    if (code === RIGHT_BRACE) {
      return context.inEntry ? closesEntry(text, at) : isBraceAlone(text, at);
    }
    return isEol(code) && this.isUnfinishedLine(start, at, context);
  }
  /** This ';' ends a value whose ']' is missing: the line ends too, and no other language follows. */
  private endsBracketless(semicolon: number): boolean {
    const next = skipBlanks(this.text, semicolon + 1);
    return endsLine(this.text, next) && !startsLanguage(this.text, next);
  }
  /** The line that ends here lacks its ';' and must not take the next one with it. */
  private isUnfinishedLine(start: number, end: number, { name, inEntry }: ValueContext): boolean {
    const { text } = this;
    const next = skipSpace(text, end);
    if (inEntry && startsEntry(text, next)) {
      return true;
    }
    const nextName = propertyNameAt(text, next);
    if (!nextName) {
      return false;
    }
    const startsProperty =
      valueKind(name) === 'plain' ? !nextName.includes(' ') && /^[A-Z]/.test(nextName) : isKnownProperty(nextName);
    return startsProperty && !this.valueGoesOn(start, end);
  }
  /** Lists and filters run over several lines; the next line may begin with a field that is called like a property. */
  private valueGoesOn(from: number, to: number): boolean {
    const value = this.text.slice(from, to).trimEnd();
    if (GOES_ON.test(value)) {
      return true;
    }
    let depth = 0;
    for (let i = 0; i < value.length; i++) {
      const code = value.charCodeAt(i);
      if (code === LEFT_PARENTHESIS) {
        depth++;
      } else if (code === RIGHT_PARENTHESIS) {
        depth--;
      }
    }
    return depth > 0;
  }

  /** The bracket that ends a value. Texts may contain brackets, and they need not balance. */
  private closingBracket(from: number, inEntry: boolean): number {
    const last = this.bracketlessSearch;
    if (inEntry === last.inEntry && from >= last.from && from < last.to - LOOK_BACK) {
      this.farSearches.add(from);
      return NOT_FOUND;
    }
    return this.searchClosingBracket(from, inEntry);
  }
  private searchClosingBracket(from: number, inEntry: boolean): number {
    const { text } = this;
    let depth = 0;
    let endOfLanguage = NOT_FOUND;
    let at = findNext(COUNTS_FOR_BRACKETS, text, from);
    while (at < text.length && !this.stopsSearch(from, at, inEntry)) {
      const code = text.charCodeAt(at);
      if (code === LEFT_BRACKET) {
        depth++;
      } else if (code === RIGHT_BRACKET) {
        depth--;
        if (this.valueEndsBehind(at, depth)) {
          return at;
        }
        if (endOfLanguage === NOT_FOUND && this.mayFollowValue(at + 1)) {
          endOfLanguage = at;
        }
      }
      at = findNext(COUNTS_FOR_BRACKETS, text, at + 1);
    }
    if (endOfLanguage === NOT_FOUND) {
      this.bracketlessSearch = { from, to: at, inEntry };
    }
    this.farSearches.add(from);
    return endOfLanguage;
  }
  /** In a bracket that is still open, another language may follow a ';'. */
  private valueEndsBehind(bracket: number, depth: number): boolean {
    return (
      this.mayFollowValue(bracket + 1) &&
      (depth <= 0 || !startsLanguage(this.text, skipBlanks(this.text, bracket + 1) + 1))
    );
  }
  /** Does a value end where this text follows it? */
  private mayFollowValue(from: number): boolean {
    const { text } = this;
    const next = skipBlanks(text, from);
    if (text.charCodeAt(next) !== SEMICOLON) {
      return closesEntry(text, next);
    }
    const code = text.charCodeAt(next + 1);
    return next + 1 >= text.length || isEol(code) || isBlank(code);
  }
  /** The search must not take the bracket of a later entry or property. */
  private stopsSearch(from: number, at: number, inEntry: boolean): boolean {
    const code = this.text.charCodeAt(at);
    if (code === RIGHT_BRACE) {
      return this.braceStopsSearch(at, inEntry);
    }
    return isEol(code) && this.lineStopsSearch(from, at, inEntry);
  }
  private braceStopsSearch(brace: number, inEntry: boolean): boolean {
    const { text } = this;
    if (isBraceAlone(text, brace)) {
      return true;
    }
    if (!inEntry || !closesEntry(text, brace)) {
      return false;
    }
    const next = skipSpace(text, brace + 1);
    return startsEntry(text, next) || next >= text.length || text.charCodeAt(next) === RIGHT_BRACE;
  }
  private lineStopsSearch(from: number, end: number, inEntry: boolean): boolean {
    const { text } = this;
    const next = skipSpace(text, end + 1);
    if (inEntry && startsEntry(text, next)) {
      return true;
    }
    if (!SEMICOLON_AT_LINE_END.test(text.slice(Math.max(from, end - LOOK_BACK), end))) {
      return false;
    }
    const name = propertyNameAt(text, next);
    return name !== undefined && isKnownProperty(name);
  }

  /** Reads from `pos` to `limit` in the language of this property. */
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
        this.filterList();
        break;
      case 'link':
        this.link();
        break;
      case 'permissions':
        this.permissions();
        break;
      case 'sourceField':
        this.sourceField();
        break;
      case 'element':
        this.wrapped(SyntaxKind.ElementReference, SyntaxKind.Name, this.limit);
        break;
      case 'plain':
        this.leaf(SyntaxKind.Text, this.limit);
        break;
    }
  }
}
