import { CARRIAGE_RETURN, LINE_FEED } from './chars.ts';

/** Adds the starts of the lines that follow a line end between `from` and `to`. */
function addLineStarts(starts: number[], text: string, from: number, to: number) {
  const lineFeed = LINE_FEED; // read once: this loop sees every character of 300 MB
  const carriageReturn = CARRIAGE_RETURN;
  for (let i = from; i < to; i++) {
    const code = text.charCodeAt(i);
    if (code === lineFeed || (code === carriageReturn && text.charCodeAt(i + 1) !== lineFeed)) {
      starts.push(i + 1);
    }
  }
}

/** Line starts of a text. Only CR LF, LF and CR end a line (FMT-005). */
export class Lines {
  private readonly starts: number[] = [0];
  private length: number;

  constructor(text: string) {
    this.length = text.length;
    addLineStarts(this.starts, text, 0, text.length);
  }

  /** Follows an edit without reading the whole text again. `text` is the new text. */
  edit(start: number, end: number, width: number, text: string) {
    const { starts } = this;
    // One character more on each side: CR and LF may have been joined or parted.
    const from = Math.max(0, start - 1);
    const to = Math.min(text.length, start + width + 1);
    const firstChanged = this.lineAt(from) + 1;
    let firstKept = firstChanged;
    while (firstKept < starts.length && starts[firstKept] <= end + 1) {
      firstKept++;
    }
    const shift = width - (end - start);
    if (shift) {
      for (let i = firstKept; i < starts.length; i++) {
        starts[i] += shift;
      }
    }
    const fresh: number[] = [];
    addLineStarts(fresh, text, from, to);
    if (fresh.length || firstKept > firstChanged) {
      starts.splice(firstChanged, firstKept - firstChanged, ...fresh);
    }
    this.length = text.length;
  }

  get count() {
    return this.starts.length;
  }
  lineAt(offset: number): number {
    let low = 0;
    let high = this.starts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.starts[middle] <= offset) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    return low;
  }
  position(offset: number) {
    const line = this.lineAt(offset);
    return { line, character: offset - this.starts[line] };
  }
  start(line: number) {
    return line < this.starts.length ? this.starts[line] : this.length;
  }
}
