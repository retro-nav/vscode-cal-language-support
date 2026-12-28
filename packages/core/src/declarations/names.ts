const QUOTE = 0x22;
const MOST_NAMES = 500_000;

/** The same few thousand names and types come back in every file: each is kept once, and not as a piece of its file, which would keep the whole text alive. */
export class Names {
  private readonly known = new Map<string, string>();

  keep(name: string): string {
    const kept = this.known.get(name);
    if (kept !== undefined) {
      return kept;
    }
    if (this.known.size > MOST_NAMES) {
      this.known.clear(); // every half-typed name would stay for ever
    }
    // The way through JSON gives a string that does not point into the text of the file.
    const copy: string = JSON.parse(JSON.stringify(name));
    this.known.set(copy, copy);
    return copy;
  }
}

/** The name that a query's column or data item gets from its field or table: `Sales (LCY)` gives `Sales_LCY` (OBJ-053). */
export const identifier = (name: string) => name.replace(/[^\p{L}\p{N}]+/gu, '_').replace(/_$/, '');

/** `"No."` and `No.` are the same name (LEX-002). */
export function unquoted(name: string): string {
  if (name.charCodeAt(0) !== QUOTE) {
    return name;
  }
  const isClosed = name.length > 1 && name.endsWith('"');
  return name.slice(1, isClosed ? -1 : undefined);
}
