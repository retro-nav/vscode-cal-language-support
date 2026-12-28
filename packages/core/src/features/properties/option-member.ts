import { foldCase } from '../../platform/platform.ts';
import { matchLength } from '../../text/text-match.ts';
import type { TextRange } from '../../text/text-range.ts';
import { balanced } from './value-text.ts';

const FOLLOWS_MEMBER = /^\s*(?:$|\.\.|[|<>=()&])/;
const SIGN = /^(?:\.\.|[|<>=()&\s])/;
const NEXT_SIGN = /\.\.|[|<>=()&]/;
/** A member that is half typed may hold parentheses itself. */
const NEXT_SIGN_BEHIND_HALF = /\.\.|[|<>=&]/;

/**
 * The member of an option around the cursor (PRP-055). Members hold any sign, so a known one is taken as a whole, the longest first;
 * signs count only where none stands.
 */
export class OptionMemberFinder {
  private readonly text: string;
  private readonly folded: string;
  private readonly cursor: number;
  /** In lower case, the longest first. */
  private readonly members: string[];

  constructor(text: string, cursor: number, options: string[]) {
    this.text = text;
    this.cursor = cursor;
    this.members = options
      .map((option) => foldCase(option.trim()))
      .filter(Boolean)
      .sort((a, b) => b.length - a.length);
    // Some letters become two in lower case, and then the places would not fit.
    const folded = foldCase(text);
    this.folded = folded.length === text.length ? folded : text;
  }

  /** In `CONST(…)`, which holds one member. */
  inConstant(): TextRange {
    const known = this.knownLength(0);
    if (known && known >= this.cursor) {
      return { start: 0, end: known };
    }
    return { start: 0, end: Math.max(this.cursor, balanced(this.text).trimEnd().length) };
  }

  /** In `FILTER(…)`, which holds several, with signs between them. */
  inFilter(): TextRange {
    const { text, cursor } = this;
    let at = 0;
    for (;;) {
      const sign = this.signLength(at);
      if (at >= cursor && (sign || at >= text.length)) {
        return { start: cursor, end: cursor };
      }
      const end = sign ? at + sign : this.memberEnd(at);
      if (!sign && end >= cursor) {
        return { start: at, end };
      }
      at = end;
    }
  }

  /** The length of the sign that stands at this place, or 0 when it belongs to a member. */
  private signLength(at: number): number {
    return this.knownLength(at) || this.isHalfTyped(at) ? 0 : matchLength(SIGN, this.text.slice(at));
  }
  private memberEnd(at: number): number {
    const known = this.knownLength(at);
    if (known) {
      return at + known;
    }
    return this.isHalfTyped(at) ? this.endOfHalfTyped(at) : this.endOfUnknown(at);
  }
  /** The length of the member that stands at this place, or 0. */
  private knownLength(at: number): number {
    const member = this.members.find(
      (name) => this.folded.startsWith(name, at) && FOLLOWS_MEMBER.test(this.text.slice(at + name.length)),
    );
    return member?.length ?? 0;
  }
  private isHalfTyped(at: number): boolean {
    const typed = this.folded.slice(at, this.cursor);
    return at < this.cursor && this.members.some((name) => name.startsWith(typed));
  }
  private endOfHalfTyped(at: number): number {
    const sign = this.text.slice(this.cursor).search(NEXT_SIGN_BEHIND_HALF);
    const piece = this.text.slice(at, sign < 0 ? undefined : this.cursor + sign);
    return Math.max(this.cursor, at + balanced(piece).trimEnd().length);
  }
  private endOfUnknown(at: number): number {
    const sign = this.text.slice(at).search(NEXT_SIGN);
    const piece = this.text.slice(at, sign < 0 ? undefined : at + sign);
    return at + piece.trimEnd().length;
  }
}
