import { LEFT_BRACE, RIGHT_BRACE, skipSpace } from '../text/chars.ts';

const FUNCTION_HEAD = String.raw`(?:LOCAL )?PROCEDURE [^\r\n]*@\d+\(`;
const EVENT_HEAD = String.raw`EVENT [^\r\n]*@-?\d+::`;
const ENTRY_HEAD = String.raw`\{[ \t]*\d+[ \t]*;`;
const ATTRIBUTES = String.raw`(?:\[(?:[^\r\n\]"']|"[^\r\n"]*"|'[^\r\n']*')*\]\s*)*`;
/**
 * Lines that stand between the parts of an object and not in a comment: a function, the end of the code, the next entry.
 * They show that a `{` was only a character, or was never closed (LEX-042).
 */
const STRUCTURE = new RegExp(
  String.raw`[\r\n][ \t]*(?:${FUNCTION_HEAD}|${EVENT_HEAD}|END\.[ \t]*[\r\n]|${ENTRY_HEAD})`,
);
const STRUCTURE_AHEAD = new RegExp(STRUCTURE.source, 'g');
/** Where reading can go on after a comment that was never closed. */
const RESUME_AHEAD = new RegExp(
  String.raw`[\r\n][ \t]*(?:${ATTRIBUTES}${FUNCTION_HEAD}|${EVENT_HEAD}|${ENTRY_HEAD})|[\r\n][ \t]{0,4}BEGIN\s+(?:END\.|\{)`,
  'g',
);
const CLOSE_AHEAD = /\}/g;
/** The end of a trigger and of its entry, which a comment has taken along. */
const TRIGGER_END = /[\r\n][ \t]*END;?\s*\}$/i;
const NEXT_ENTRY = new RegExp(ENTRY_HEAD, 'y');

const BEGIN_BEFORE = /\bBEGIN\s*$/i;
const END_BEHIND = /^\s*END\.\s*\}/;
const COMMENTED_BEGIN = /[\r\n][ \t]*BEGIN\s*\{/;
/** How far `BEGIN` and `END.` may stand from the comment between them. */
const BEFORE_DOCUMENTATION = 40;
const BEHIND_DOCUMENTATION = 200;

const NOT_FOUND = -1;

interface Match {
  /** Where the search began. */
  readonly from: number;
  /** Infinity when nothing was found. */
  readonly start: number;
  readonly end: number;
}

/** Does the next numbered entry begin here, as `{ 1 ;`? */
export function isNumberedEntry(text: string, at: number): boolean {
  NEXT_ENTRY.lastIndex = at;
  return NEXT_ENTRY.test(text);
}

/** Finds the ends of block comments, also of those that somebody forgot to close (LEX-042). */
export class CommentReader {
  /** The comment that was read last has no end of its own. */
  unclosed = false;
  private readonly text: string;
  /** Receives the start of each comment whose end depends on text far away. */
  private readonly farSearches: Set<number>;
  /** Each `{` with the end of the `}` that closes it, from `bracesFrom` on. Found once: many comments may need it. */
  private closingBraces: Map<number, number> | null = null;
  private bracesFrom = 0;
  /** What was found last with each expression: from there on, nothing stands before it. */
  private readonly lastMatches = new Map<RegExp, Match>();

  constructor(text: string, farSearches: Set<number>) {
    this.text = text;
    this.farSearches = farSearches;
  }

  /** The end of the comment that begins at `from`; when it has none, the place where reading can go on. */
  endOf(from: number, limit: number): number {
    this.unclosed = false;
    const nearest = this.nearestClose(from, limit);
    const matching = this.matchingClose(from, nearest, limit);
    const isSimple = matching !== NOT_FOUND && matching === nearest;
    if (isSimple) {
      if (!this.tookStructure(from, nearest, limit)) {
        return nearest;
      }
    } else {
      const end = this.endOfNested(from, nearest, matching);
      if (end !== NOT_FOUND) {
        return end;
      }
    }
    this.farSearches.add(from);
    this.unclosed = true;
    return this.resumeAfter(from, isSimple ? nearest : NOT_FOUND, limit);
  }

  private nearestClose(from: number, limit: number): number {
    const { start } = this.findAhead(CLOSE_AHEAD, from);
    return start < limit ? start + 1 : NOT_FOUND;
  }
  /** The end of the `}` that balances the `{` at `from`. */
  private matchingClose(from: number, nearest: number, limit: number): number {
    if (nearest === NOT_FOUND || !this.text.slice(from + 1, nearest).includes('{')) {
      return nearest;
    }
    const end = this.balancedClose(from);
    return end > limit ? NOT_FOUND : end;
  }
  private endOfNested(from: number, nearest: number, matching: number): number {
    if (matching !== NOT_FOUND && !this.holdsStructure(nearest, matching - 1)) {
      return matching;
    }
    this.farSearches.add(from);
    if (nearest === NOT_FOUND) {
      return NOT_FOUND;
    }
    return !this.holdsStructure(from, nearest - 1) || this.isDocumentation(from, nearest) ? nearest : NOT_FOUND;
  }
  private resumeAfter(from: number, simpleEnd: number, limit: number): number {
    const trigger = simpleEnd === NOT_FOUND ? null : TRIGGER_END.exec(this.text.slice(from, simpleEnd));
    const next = this.findAhead(RESUME_AHEAD, from);
    return Math.min(trigger ? from + trigger.index : limit, next.end <= limit ? next.start : limit);
  }

  private balancedClose(from: number): number {
    if (!this.closingBraces || from < this.bracesFrom) {
      this.closingBraces = this.pairBraces(from);
      this.bracesFrom = from;
    }
    return this.closingBraces.get(from) ?? NOT_FOUND;
  }
  private pairBraces(from: number): Map<number, number> {
    const { text } = this;
    const pairs = new Map<number, number>();
    const open: number[] = [];
    for (let i = from; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (code === LEFT_BRACE) {
        open.push(i);
      } else if (code === RIGHT_BRACE) {
        const start = open.pop();
        if (start !== undefined) {
          pairs.set(start, i + 1);
        }
      }
    }
    return pairs;
  }
  private findAhead(expression: RegExp, from: number): Match {
    const last = this.lastMatches.get(expression);
    if (last && from >= last.from && from <= last.start) {
      return last;
    }
    expression.lastIndex = from;
    const match = expression.exec(this.text);
    const found = match
      ? { from, start: match.index, end: expression.lastIndex }
      : { from, start: Number.POSITIVE_INFINITY, end: 0 };
    this.lastMatches.set(expression, found);
    return found;
  }

  /** Does a line of the structure stand between these places? */
  private holdsStructure(from: number, to: number): boolean {
    const found = this.findAhead(STRUCTURE_AHEAD, from);
    return found.start < to && (found.end <= to || STRUCTURE.test(this.text.slice(from, to)));
  }
  /** In code an END follows every comment. Where a section or the next entry follows, the `}` belonged to them. */
  private tookStructure(from: number, end: number, limit: number): boolean {
    const { text } = this;
    if (limit !== text.length) {
      return false;
    }
    const next = skipSpace(text, end);
    const code = text.charCodeAt(next);
    if (code === LEFT_BRACE) {
      return isNumberedEntry(text, next) && TRIGGER_END.test(text.slice(from, end));
    }
    if (code !== RIGHT_BRACE && next < text.length) {
      return false;
    }
    const comment = text.slice(from, end);
    return STRUCTURE.test(comment) || TRIGGER_END.test(comment);
  }
  /** History may quote whole functions (FMT-051). */
  private isDocumentation(from: number, end: number): boolean {
    const { text } = this;
    return (
      BEGIN_BEFORE.test(text.slice(Math.max(0, from - BEFORE_DOCUMENTATION), from)) &&
      END_BEHIND.test(text.slice(end, end + BEHIND_DOCUMENTATION)) &&
      !COMMENTED_BEGIN.test(text.slice(from, end))
    );
  }
}
