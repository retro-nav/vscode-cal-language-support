// JSON with comments, read with the place of everything in it, so that a mistake can be marked where it is.
import type { TextRange } from '../../text/text-range.ts';

export type JsonNode = TextRange &
  (
    | { is: 'text'; value: string }
    /** `written`: as it stands in the text, where `1.00` is another tag than `1`. */
    | { is: 'other'; value: number | boolean | null; written?: string }
    | { is: 'list'; items: JsonNode[] }
    | { is: 'object'; members: JsonMember[] }
  );
export type JsonObject = Extract<JsonNode, { is: 'object' }>;
export interface JsonMember {
  key: Extract<JsonNode, { is: 'text' }>;
  value: JsonNode;
}

/** The text is no JSON from here on. */
export class JsonError extends Error {
  readonly place: TextRange;

  constructor(message: string, place: TextRange) {
    super(message);
    this.place = place;
  }
}

const BLANKS_AND_COMMENTS = /(?:\s+|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/)*/y;
const TEXT = /"(?:[^"\\\r\n]|\\.)*"/y;
const WORD = /[^\s,:[\]{}"/]+/y;
/** Never fails, so it never tries again: with a comma behind it the same pattern would, twice as long for each blank. */
export function behindBlanks(text: string, at: number): number {
  BLANKS_AND_COMMENTS.lastIndex = at;
  return BLANKS_AND_COMMENTS.test(text) ? BLANKS_AND_COMMENTS.lastIndex : at;
}
/** Nobody nests a configuration so deep; without a limit, brackets alone could fill the stack. */
const DEEPEST = 100;

class JsonReader {
  private readonly text: string;
  private at = 0;
  private depth = 0;

  constructor(text: string) {
    this.text = text;
  }

  readAll(): JsonNode {
    this.skipBlanks();
    const node = this.readValue();
    this.skipBlanks();
    if (this.at < this.text.length) {
      throw this.error('Nothing may follow here.');
    }
    return node;
  }

  private readValue(): JsonNode {
    switch (this.text[this.at]) {
      case '{':
        return this.readObject();
      case '[':
        return this.readList();
      case '"':
        return this.readText();
      default:
        return this.readOther();
    }
  }

  private readObject(): JsonNode {
    const start = this.at;
    const members: JsonMember[] = [];
    this.readItems('}', () => {
      if (this.text[this.at] !== '"') {
        throw this.error('A name in quotes is missing here.');
      }
      const key = this.readText();
      this.skipBlanks();
      if (this.text[this.at] !== ':') {
        throw this.error("A ':' is missing here.");
      }
      this.at++;
      this.skipBlanks();
      members.push({ key, value: this.readValue() });
    });
    return { is: 'object', members, start, end: this.at };
  }

  private readList(): JsonNode {
    const start = this.at;
    const items: JsonNode[] = [];
    this.readItems(']', () => items.push(this.readValue()));
    return { is: 'list', items, start, end: this.at };
  }

  /** From the opening bracket to behind the closing one, with commas between the items. */
  private readItems(close: string, readItem: () => void) {
    if (++this.depth > DEEPEST) {
      throw this.error('This is nested too deep.');
    }
    this.at++;
    this.skipBlanks();
    while (this.text[this.at] !== close) {
      readItem();
      this.skipBlanks();
      if (this.text[this.at] === ',') {
        this.at++;
        this.skipBlanks();
        if (this.text[this.at] === close) {
          throw this.error(`Something is missing between ',' and '${close}'.`);
        }
      } else if (this.text[this.at] !== close) {
        throw this.error(`A ',' or '${close}' is missing here.`);
      }
    }
    this.at++;
    this.depth--;
  }

  private readText(): Extract<JsonNode, { is: 'text' }> {
    const place = this.match(TEXT);
    if (!place) {
      throw this.error('This text has no end.');
    }
    const advice =
      'A \\ has a meaning of its own in a text: write it twice, or / between folders. A tab is written as \\t.';
    return { is: 'text', value: this.parse(place, advice) as string, ...place };
  }

  private readOther(): JsonNode {
    const place = this.match(WORD);
    if (!place) {
      throw this.error('A value is missing here.');
    }
    return {
      is: 'other',
      value: this.parse(place, 'This is neither a text in quotes, nor a number, nor true or false.') as
        | number
        | boolean
        | null,
      ...place,
    };
  }

  private parse(place: TextRange, advice: string): unknown {
    try {
      return JSON.parse(this.text.slice(place.start, place.end));
    } catch {
      throw new JsonError(advice, place);
    }
  }

  private skipBlanks() {
    this.at = behindBlanks(this.text, this.at);
  }

  private match(pattern: RegExp): TextRange | undefined {
    const start = this.at;
    pattern.lastIndex = start;
    if (!pattern.test(this.text)) {
      return undefined;
    }
    this.at = pattern.lastIndex;
    return { start, end: this.at };
  }

  /** At what stands here, or at the last character of the text. */
  private error(message: string): JsonError {
    const start = Math.max(0, Math.min(this.at, this.text.length - 1));
    return new JsonError(message, { start, end: Math.min(start + 1, this.text.length) });
  }
}

/** Throws a `JsonError` at the first mistake. */
export const readJson = (text: string): JsonNode => new JsonReader(text).readAll();
