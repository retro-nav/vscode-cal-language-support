/** Line starts of a text. Only CR LF, LF and CR end a line (FMT-005). */
export class Lines {
  private starts: number[] = [0];
  private length: number;
  constructor(text: string) {
    this.length = text.length;
    this.find(text, 0, text.length, this.starts);
  }
  private find(text: string, from: number, to: number, into: number[]) {
    for (let i = from; i < to; i++) {
      const c = text.charCodeAt(i);
      if (c === 10 || (c === 13 && text.charCodeAt(i + 1) !== 10)) {
        into.push(i + 1);
      }
    }
  }
  /** Follows an edit without reading the whole text again. `text` is the new text. */
  edit(start: number, end: number, width: number, text: string) {
    const { starts } = this;
    const delta = width - (end - start);
    // One character more on each side: CR and LF may have been joined or parted.
    const from = Math.max(0, start - 1);
    const to = Math.min(text.length, start + width + 1);
    let first = this.lineAt(from) + 1;
    let last = first;
    while (last < starts.length && starts[last] <= end + 1) {
      last++;
    }
    while (first < last && starts[first] <= from) {
      first++;
    }
    const found: number[] = [];
    this.find(text, from, to, found);
    if (delta) {
      for (let i = last; i < starts.length; i++) {
        starts[i] += delta;
      }
    }
    if (found.length || last > first) {
      starts.splice(first, last - first, ...found);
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
      const mid = (low + high + 1) >> 1;
      if (this.starts[mid] <= offset) {
        low = mid;
      } else {
        high = mid - 1;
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
