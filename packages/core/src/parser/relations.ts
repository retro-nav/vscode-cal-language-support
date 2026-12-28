import { COMMA, LEFT_PARENTHESIS, RIGHT_PARENTHESIS, skipSpace, trimEnd } from '../text/chars.ts';
import { SyntaxKind } from '../syntax/kinds.ts';
import { matchAt } from './landmarks.ts';
import { SimpleValueParser } from './simple-values.ts';

/** What shows that a name is in truth a condition without its parenthesis. */
const CONDITION = /=\s*(?:CONST|FIELD|FILTER)|\sWHERE\b/i;
const FILTER_KEYWORD = /=\s*(CONST|FIELD|FILTER)\s*\(/gi;
/** Behind a comma: the next filter, its field and its keyword. */
const NEXT_FILTER = /[^=()]*(?:\([^=]*)?=\s*(?:CONST|FIELD|FILTER)\s*\(/iy;
const FIELD_FUNCTION = /^(UPPERLIMIT|FILTER)\s*\(/i;
const END_OF_FORMULA = /\s*\)?\s*(?:$|\]|,|ELSE\b)/iy;

const AGGREGATE = /(?:Exist|Sum|Average|Count|Min|Max|Lookup)(?=\s*\()/iy;
const IF = /IF(?=\s*\()/iy;
const ELSE = /ELSE\b/iy;
const WHERE = /WHERE(?=\s*\()/iy;
const SORTING = /SORTING(?=\s*\()/iy;
const ORDER = /ORDER(?=\s*\()/iy;
const DIRECTION = /Ascending|Descending/iy;
const BEHIND_TABLE = /\.|\s+WHERE\s*\(|\s+ELSE\b/gi;
const BEHIND_FIELD = /\s+WHERE\s*\(|\s+ELSE\b/gi;
const BEHIND_SORTING = /\)\s*(?:ORDER\s*\(|WHERE\s*\()/gi;

/** Values that name a table, its fields and conditions on them: relations, formulas, views and links (chapter 08). */
export class RelationParser extends SimpleValueParser {
  /** `Sum("Cust. Ledger Entry".Amount WHERE (…))` (PRP-010) */
  protected formula() {
    this.open(SyntaxKind.CalcFormula);
    if (this.text[this.pos] === '-') {
      this.leaf(SyntaxKind.Minus, this.pos + 1);
    }
    if (this.word(AGGREGATE) && this.symbol('(', SyntaxKind.LParen)) {
      this.target(true);
      this.closeParenthesis();
    }
    this.close();
  }
  /** `IF (…) Target ELSE …` (PRP-011) */
  protected relation() {
    this.open(SyntaxKind.TableRelation);
    let goesOn = true;
    while (goesOn && this.pos < this.limit) {
      this.spaceInValue();
      if (this.word(IF)) {
        this.conditions();
        this.spaceInValue();
      }
      this.target(false);
      this.spaceInValue();
      goesOn = this.word(ELSE);
    }
    this.close();
  }
  private target(inFormula: boolean) {
    this.spaceInValue();
    const { pos: start, problemCount } = this;
    this.open(SyntaxKind.RelationTarget);
    this.open(SyntaxKind.TableReference);
    this.nameUpTo(BEHIND_TABLE, inFormula);
    this.close();
    if (this.text[this.pos] === '.' && this.pos < this.limit) {
      this.leaf(SyntaxKind.Dot, this.pos + 1);
      this.open(SyntaxKind.FieldReference);
      this.nameUpTo(BEHIND_FIELD, inFormula);
      this.close();
    }
    if (this.problemCount === problemCount && CONDITION.test(this.text.slice(start, this.pos))) {
      this.fault('missing-token', start, 0, '(');
    }
    this.spaceInValue();
    this.where();
    this.close();
  }
  /** A name in quotes, or everything up to `stop`: names contain spaces, dots and brackets (PRP-002, PRP-006, PRP-008). */
  private nameUpTo(stop: RegExp, inFormula: boolean) {
    const closingQuote = this.atDoubleQuote() ? this.find('"', this.pos + 1) : this.limit;
    if (closingQuote < this.limit) {
      this.leaf(SyntaxKind.QuotedIdent, closingQuote + 1);
      return;
    }
    const match = matchAt(stop, this.text, this.pos);
    let end = match ? Math.min(match.index, this.limit) : this.limit;
    if (end === this.limit && inFormula && this.text.charCodeAt(end - 1) === RIGHT_PARENTHESIS) {
      end--;
    }
    this.leaf(SyntaxKind.Name, trimEnd(this.text, this.pos, end));
  }
  private where() {
    if (this.word(WHERE)) {
      this.conditions();
    }
  }
  private conditions() {
    this.symbol('(', SyntaxKind.LParen);
    this.filters();
    this.closeParenthesis();
  }

  protected filterList() {
    this.open(SyntaxKind.FilterList);
    this.filters();
    this.close();
  }
  protected link() {
    this.open(SyntaxKind.Link);
    this.filters(true);
    this.close();
  }
  /** `Field=FIELD(Field),Field=CONST(…)`, or `Field=DataItem.Field` in a query (PRP-030, PRP-031). */
  private filters(isLink = false) {
    let goesOn = true;
    while (goesOn && this.pos < this.limit) {
      this.spaceInValue();
      const equals = this.find('=');
      if (equals >= this.limit) {
        return;
      }
      const comma = this.find(',');
      const keyword = matchAt(FILTER_KEYWORD, this.text, this.pos);
      this.open(SyntaxKind.Filter);
      if (!keyword || keyword.index >= this.limit || (equals < keyword.index && comma < keyword.index)) {
        this.linkFilter(equals, comma, isLink);
      } else {
        this.keywordFilter(keyword.index, keyword[1]);
      }
      this.close();
      goesOn = this.symbol(',', SyntaxKind.Comma);
    }
  }
  /** `Field=DataItem.Field` */
  private linkFilter(equals: number, end: number, isLink: boolean) {
    this.fieldName(equals);
    this.leaf(SyntaxKind.Eq, this.pos + 1);
    this.spaceInValue();
    // Only a link names a field this way, and always with its owner; elsewhere it is `CONST` without its parenthesis.
    if (!isLink || this.find('.') >= end) {
      this.fault('missing-token', this.pos, 0, '(');
    }
    this.linkedField(end);
  }
  /** `Field=CONST(…)`, `Field=FILTER(…)` or `Field=FIELD(…)` */
  private keywordFilter(equals: number, keyword: string) {
    if (CONDITION.test(this.text.slice(this.pos, equals))) {
      this.fault('missing-token', this.pos, 0, '(');
    }
    this.fieldName(equals);
    this.leaf(SyntaxKind.Eq, this.pos + 1);
    this.spaceInValue();
    this.leaf(SyntaxKind.Word, this.pos + keyword.length);
    this.symbol('(', SyntaxKind.LParen);
    const end = this.argumentEnd(this.pos);
    if (keyword.toUpperCase() === 'FIELD') {
      this.fieldArgument(end);
    } else {
      this.leaf(SyntaxKind.Text, end);
    }
    this.closeParenthesis();
  }
  private linkedField(end: number) {
    const isQuoted = this.atDoubleQuote();
    const dot = this.find('.', isQuoted ? this.find('"', this.pos + 1) + 1 : this.pos);
    if (dot < end) {
      this.wrapped(SyntaxKind.ElementReference, isQuoted ? SyntaxKind.QuotedIdent : SyntaxKind.Name, dot);
      this.leaf(SyntaxKind.Dot, dot + 1);
    }
    this.wrapped(
      SyntaxKind.FieldReference,
      this.atDoubleQuote() ? SyntaxKind.QuotedIdent : SyntaxKind.Name,
      trimEnd(this.text, this.pos, end),
    );
  }
  /** `FIELD(UPPERLIMIT(Date Filter))`, `FIELD(FILTER(Totaling))` */
  private fieldArgument(end: number) {
    const match = FIELD_FUNCTION.exec(this.text.slice(this.pos, end));
    if (match && this.text.charCodeAt(end - 1) === RIGHT_PARENTHESIS) {
      this.leaf(SyntaxKind.Word, this.pos + match[1].length);
      this.symbol('(', SyntaxKind.LParen);
      this.fieldArgument(end - 1);
      this.leaf(SyntaxKind.RParen, end);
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
      const code = text.charCodeAt(i);
      if (code === LEFT_PARENTHESIS) {
        depth++;
      } else if (code === RIGHT_PARENTHESIS) {
        if (depth === 0 || this.nextFilterFollows(i + 1)) {
          return i;
        }
        depth--;
        last = i;
      }
    }
    return last < 0 ? limit : this.unbalancedEnd(from, last);
  }
  private nextFilterFollows(from: number): boolean {
    const comma = skipSpace(this.text, from, this.limit);
    return (
      this.text.charCodeAt(comma) === COMMA &&
      matchAt(NEXT_FILTER, this.text, comma + 1) !== null &&
      NEXT_FILTER.lastIndex <= this.limit
    );
  }
  /** Unbalanced to the end: the outer bracket, if there is one, is the last. */
  private unbalancedEnd(from: number, last: number): number {
    if (!matchAt(END_OF_FORMULA, this.text.slice(0, this.limit), last)) {
      return this.limit;
    }
    const inner = this.text.lastIndexOf(')', last - 1);
    return inner > from ? inner : last;
  }

  /** `SORTING(…) ORDER(…) WHERE(…)`, each of which may be missing. */
  protected view() {
    this.open(SyntaxKind.View);
    if (this.word(SORTING)) {
      this.sorting();
    }
    if (this.word(ORDER)) {
      this.order();
    }
    this.where();
    this.close();
  }
  private sorting() {
    this.openAt(this.mark() - 1, SyntaxKind.Sorting);
    this.symbol('(', SyntaxKind.LParen);
    const next = matchAt(BEHIND_SORTING, this.text, this.pos);
    const { limit } = this;
    this.limit = next && next.index < limit ? next.index : this.argumentEnd(this.pos);
    this.fieldList();
    this.limit = limit;
    this.closeParenthesis();
    this.close();
    this.spaceInValue();
  }
  private order() {
    this.openAt(this.mark() - 1, SyntaxKind.Order);
    this.symbol('(', SyntaxKind.LParen);
    this.word(DIRECTION);
    this.closeParenthesis();
    this.close();
    this.spaceInValue();
  }
}
