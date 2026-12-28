import { type Green, Parser, SyntaxKind } from '../../src/index.ts';

/** Reads statements without a declaration around them, up to the end, past everything that belongs to none. */
class ListingParser extends Parser {
  read(): Green {
    this.open(SyntaxKind.Block);
    this.start();
    this.statements();
    while (this.kind !== SyntaxKind.EOF) {
      this.open(SyntaxKind.NotUnderstood);
      this.bump();
      this.close();
      this.statements();
    }
    this.flush();
    this.close();
    return this.take();
  }
}

export const readListing = (text: string): Green => new ListingParser(text).read();
