/** Line starts of a text. Only CR LF, LF and CR end a line (FMT-005). */
export class Lines {
  private starts: number[] = [0];
  private length: number;
  constructor(text: string) {
    this.length = text.length;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      if (c === 10 || (c === 13 && text.charCodeAt(i + 1) !== 10)) this.starts.push(i + 1);
    }
  }
  get count() { return this.starts.length; }
  lineAt(offset: number): number {
    let low = 0, high = this.starts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (this.starts[mid] <= offset) low = mid; else high = mid - 1;
    }
    return low;
  }
  position(offset: number) { const line = this.lineAt(offset); return { line, character: offset - this.starts[line] }; }
  start(line: number) { return line < this.starts.length ? this.starts[line] : this.length; }
}
