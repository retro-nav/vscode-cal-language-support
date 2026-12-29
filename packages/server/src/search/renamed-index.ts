import { CalDocument, type ObjectDeclaration, declarations } from '@cal/core';
import type { Index } from '../workspace/index.ts';
import type { SearchedIndex } from './uses.ts';

/** The workspace as it would be after some texts were changed. No object gets another type, number or name. */
export class RenamedIndex implements SearchedIndex {
  private readonly index: Index;
  private readonly changed: Map<string, ObjectDeclaration[]>;

  constructor(index: Index, texts: ReadonlyMap<string, string>) {
    this.index = index;
    this.changed = new Map([...texts].map(([file, text]) => [file, declarations(new CalDocument(text))]));
  }

  object(type: string, id: number): ObjectDeclaration | undefined {
    const [found] = this.index.objects(type, id);
    const declared = found && this.changed.get(found.file);
    return declared ? declared.find((object) => object.type === type && object.id === id) : found?.object;
  }
  named(type: string, name: string): ObjectDeclaration | undefined {
    const found = this.index.named(type, name);
    return found && this.object(type, found.id);
  }
  paths() {
    return this.index.paths();
  }
  size(file: string) {
    return this.index.size(file);
  }
  get codePage() {
    return this.index.codePage;
  }
}
