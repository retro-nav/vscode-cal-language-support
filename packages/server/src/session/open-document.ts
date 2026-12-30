import {
  CalDocument,
  type Edit,
  type FindingKey,
  Lines,
  Meanings,
  type ObjectDeclaration,
  type ReportedProblem,
  type TextRange,
  type Workspace,
  applyEdits,
  declarations,
} from '@cal/core';
import type { Position, Range, TextDocumentContentChangeEvent } from 'vscode-languageserver/node';

/** Up to this many typed characters the table of lines is corrected in place; above, it is made again. */
const MAX_TYPED_IN_PLACE = 10_000;

/** What was derived from the text, and from which state of it. */
interface Derived<T> {
  value: T;
  doc: CalDocument;
  edits: number;
  generation: number;
}
export interface DeletedObject {
  type: string;
  id: number;
  name: string;
}
/** A place that names an object that was deleted. */
interface DeletedName extends TextRange {
  object: DeletedObject;
}
/** Beside a baseline that may accept it, with what it is known by there. */
export type FoundProblem = ReportedProblem & { key?: FindingKey };
type PartialChange = Extract<TextDocumentContentChangeEvent, { range: Range }>;

/** The index with a number that grows whenever other files declare something else. */
export interface VersionedWorkspace extends Workspace {
  currentGeneration(): number;
}

/** A document as the editor shows it: unsaved text counts, never the file. */
export class OpenDocument {
  readonly uri: string;
  version: number;
  doc: CalDocument;
  lines: Lines;
  /** Grows with every change of the text. */
  edits = 0;
  /** The text that `lines` belongs to. Ahead of `doc` only while changes come in. */
  private text: string;
  /** Found by the last search, and moved with the text since. */
  private foundProblems: FoundProblem[] = [];
  /** What nothing in the project uses, by its last check. Moved with the text too. */
  unused: FoundProblem[] = [];
  /** Moved with the text too. */
  deletedNames: DeletedName[] = [];
  private searchedState?: Derived<true>;
  private derivedMeanings?: Derived<Meanings>;
  private derivedObjects?: Derived<ObjectDeclaration[]>;

  constructor(uri: string, text: string, version: number) {
    this.uri = uri;
    this.version = version;
    this.text = text;
    this.doc = new CalDocument(text);
    this.lines = new Lines(text);
  }

  offset(position: Position): number {
    const start = this.lines.start(position.line);
    let end = position.line + 1 < this.lines.count ? this.lines.start(position.line + 1) : this.text.length;
    while (end > start && /[\r\n]/.test(this.text[end - 1])) {
      end--;
    }
    // LSP: a column behind the end of a line means its end.
    return Math.min(start + position.character, end);
  }

  range(start: number, end: number): Range {
    return { start: this.lines.position(start), end: this.lines.position(end) };
  }

  objects(): ObjectDeclaration[] {
    if (!this.isFresh(this.derivedObjects, 0)) {
      this.derivedObjects = this.derive(declarations(this.doc), 0);
    }
    return this.derivedObjects.value;
  }

  meanings(workspace: VersionedWorkspace): Meanings {
    const generation = workspace.currentGeneration();
    if (!this.isFresh(this.derivedMeanings, generation)) {
      this.derivedMeanings = this.derive(new Meanings(this.doc, workspace), generation);
    }
    return this.derivedMeanings.value;
  }

  /** Problems that depend on what names mean. A search takes time, so these may be as old as the last pause in typing. */
  get problemsOfMeaning(): readonly FoundProblem[] {
    return this.foundProblems;
  }

  isSearched(generation: number): boolean {
    return this.isFresh(this.searchedState, generation);
  }

  keepProblems(found: FoundProblem[], generation: number) {
    this.foundProblems = found;
    this.searchedState = this.derive(true, generation);
  }

  /** Found by somebody else, and true until this document has been searched. */
  showProblems(found: FoundProblem[]) {
    this.foundProblems = found;
  }

  /** What was found stays until the next search is over. */
  searchAgain() {
    this.searchedState = undefined;
  }

  forgetProblems() {
    this.foundProblems = [];
    this.searchedState = undefined;
  }

  /** Replace All and several cursors send many changes, from the last in the text to the first. Those are read together. */
  apply(changes: readonly TextDocumentContentChangeEvent[], version: number) {
    let batch: Edit[] = [];
    let mustReadAll = false;
    for (const change of changes) {
      if (!('range' in change)) {
        batch = [];
        this.foundProblems = [];
        this.unused = [];
        this.deletedNames = [];
        this.show(change.text);
        mustReadAll = true;
        continue;
      }
      let edit = this.toEdit(change);
      const previous = batch.at(-1);
      if (previous && edit.end > previous.start) {
        this.show(applyEdits(this.text, batch));
        batch = [];
        mustReadAll = true;
        edit = this.toEdit(change);
      }
      batch.push(edit);
      this.foundProblems = this.foundProblems.flatMap((problem) => movedBy(edit, problem));
      this.unused = this.unused.flatMap((problem) => movedBy(edit, problem));
      this.deletedNames = this.deletedNames.flatMap((name) => movedBy(edit, name));
    }
    if (mustReadAll) {
      if (batch.length) {
        this.show(applyEdits(this.text, batch));
      }
      this.doc = new CalDocument(this.text);
    } else {
      this.editInPlace(batch);
    }
    this.version = version;
    this.edits++;
  }

  private editInPlace(batch: Edit[]) {
    this.doc.editAll(batch);
    this.text = this.doc.text;
    const [first] = batch;
    if (batch.length === 1 && first.text.length < MAX_TYPED_IN_PLACE) {
      this.lines.edit(first.start, first.end, first.text.length, this.text);
    } else if (batch.length) {
      this.lines = new Lines(this.text);
    }
  }

  private toEdit({ range, text }: PartialChange): Edit {
    const start = this.offset(range.start);
    return { start, end: Math.max(start, this.offset(range.end)), text };
  }

  private show(text: string) {
    this.text = text;
    this.lines = new Lines(text);
  }

  private derive<T>(value: T, generation: number): Derived<T> {
    return { value, doc: this.doc, edits: this.edits, generation };
  }

  private isFresh<T>(derived: Derived<T> | undefined, generation: number): derived is Derived<T> {
    return derived?.doc === this.doc && derived.edits === this.edits && derived.generation === generation;
  }
}

/** Where something stands after an edit; none where the edit touches it. */
function movedBy<T extends TextRange>({ start, end, text }: Edit, place: T): T[] {
  if (place.end < start) {
    return [place];
  }
  const shift = text.length - (end - start);
  return place.start > end ? [{ ...place, start: place.start + shift, end: place.end + shift }] : [];
}
