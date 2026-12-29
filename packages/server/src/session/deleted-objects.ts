import { foldCase, hasSoundHeaders } from '@cal/core';
import { type Diagnostic, DiagnosticSeverity, type Range } from 'vscode-languageserver/node';
import { uriOf } from '../search/location.ts';
import type { Uses } from '../search/seeker.ts';
import { titleOf } from '../search/symbol-search.ts';
import { DECLARED } from '../search/use-flags.ts';
import { findUsesInFiles } from '../search/uses.ts';
import { type Found, fileOf } from '../workspace/index.ts';
import { foldersAround } from '../workspace/paths.ts';
import type { DeletedObject, OpenDocument } from './open-document.ts';
import type { Session } from './session.ts';

const SETTLE_MS = 300;
export const DELETED_OBJECT = 'deleted-object';

interface Mark {
  range: Range;
  object: DeletedObject;
}
const keyOf = ({ type, id }: DeletedObject) => `${type} ${id}`;
const withoutParts = ({ type, id, name }: DeletedObject): DeletedObject => ({ type, id, name });
const hasFile = (uri: string) => fileOf(uri) !== uri;

/**
 * Objects that somebody deleted in the editor, and the places that still name them (F-WSP-11), until the object is back. Two things are
 * certainly a deletion: the editor says that it has deleted a file, or a document is saved without an object that its file had since it was
 * opened. All else, as a branch switch or a number that was saved while it was being typed, marks nothing.
 */
export class DeletedObjects {
  private readonly session: Session;
  private readonly publish: (document: OpenDocument) => void;
  /** Until the object is in a file again. While only an open document has it, nothing is marked. */
  private readonly deleted = new Map<string, DeletedObject>();
  /** What the file of each open document had when it was opened, or as soon as that was known. */
  private readonly atOpening = new Map<string, ReadonlySet<string>>();
  /** What the editor is about to delete, by the file or folder; afterwards nobody would know what was in it. */
  private readonly leaving = new Map<string, Found[]>();
  /** What was in deleted files. A document that is still open may hold it yet. */
  private gone: Found[] = [];
  /** By file, as the last search found them. In an open document they move with its text. */
  private readonly marks = new Map<string, Mark[]>();
  private timer: NodeJS.Timeout | undefined;
  /** Files whose text is not that of the last search. */
  private readonly touched = new Set<string>();
  /** The objects and the state of the files that were searched last. */
  private searched = '';
  /** The objects that are being searched for. */
  private searching = '';
  /** Grows with each search; an older one that still runs sees it and ends. */
  private run = 0;

  constructor(session: Session, publish: (document: OpenDocument) => void) {
    this.session = session;
    this.publish = publish;
  }

  marksIn(uri: string): Diagnostic[] {
    if (this.session.settings.problemsOff.has(DELETED_OBJECT)) {
      return [];
    }
    const document = this.session.documents.get(uri);
    const marks = document
      ? document.deletedNames.map(({ start, end, object }) => ({ range: document.range(start, end), object }))
      : (this.marks.get(fileOf(uri)) ?? []);
    return marks.map(toDiagnostic);
  }

  // ---- what happens in the editor

  filesWillGo(uris: string[]) {
    const { index } = this.session;
    for (const uri of uris) {
      this.leaving.set(fileOf(uri), []);
    }
    for (const file of index.paths()) {
      const objects = index.declaredOnDisk(file) ?? [];
      for (const path of [file, ...foldersAround(file)]) {
        this.leaving.get(path)?.push(...objects.map((object) => ({ file, object })));
      }
    }
  }

  filesAreGone(uris: string[]) {
    for (const path of uris.map(fileOf)) {
      this.gone.push(...(this.leaving.get(path) ?? []));
      this.leaving.delete(path);
    }
    // The news about the disk may come later than this.
    void this.session.index.filesChanged(uris.map((uri) => ({ uri, deleted: true })));
    this.schedule();
  }

  documentSaved(document: OpenDocument) {
    const { index } = this.session;
    const known = this.atOpening.get(document.uri);
    // While files are read, what is known of this one may be from before a branch switch.
    const isCertain = !index.busy && hasSoundHeaders(document.doc);
    const before = isCertain ? (index.declaredOnDisk(fileOf(document.uri)) ?? []) : [];
    const saved = new Set(document.objects().map(keyOf));
    for (const object of before) {
      if (known?.has(keyOf(object)) && !saved.has(keyOf(object))) {
        this.deleted.set(keyOf(object), withoutParts(object));
      }
    }
    this.schedule();
  }

  documentOpened(document: OpenDocument) {
    this.noteFilesOfDocuments();
    showIn(document, this.marks.get(fileOf(document.uri)) ?? []);
    this.documentChanged(document.uri);
  }

  documentChanged(uri: string) {
    this.touched.add(fileOf(uri));
    this.schedule();
  }

  documentClosed(uri: string) {
    this.atOpening.delete(uri);
    if (hasFile(uri)) {
      this.touched.add(fileOf(uri));
    } else {
      this.marks.delete(uri);
    }
    this.schedule();
  }

  /** Something changed on the disk, or in a document. */
  schedule() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.look().catch((error) => {
        this.searching = '';
        this.session.connection.console.error(`Looking for deleted objects failed: ${error}`);
      });
    }, SETTLE_MS);
  }

  /** The marks in files that are not open; the others go along with the problems of their document. */
  publishClosedFiles() {
    this.publishMarks(this.marks.keys(), { open: false });
  }

  stop() {
    this.run++;
    clearTimeout(this.timer);
  }

  // ---- looking for places

  private async look() {
    const { index } = this.session;
    if (index.busy) {
      return; // the end of reading schedules again
    }
    this.noteFilesOfDocuments();
    this.gone = this.gone.filter((found) => !this.isDecided(found));
    for (const [key, object] of this.deleted) {
      if (this.isInFile(object)) {
        this.deleted.delete(key);
      }
    }
    const missing = [...this.deleted.values()].filter(({ type, id }) => !index.object(type, id));
    if (missing.length) {
      await this.findPlaces(missing);
    } else {
      this.forgetMarks();
    }
  }

  private noteFilesOfDocuments() {
    const { index, documents } = this.session;
    if (index.busy) {
      return;
    }
    for (const uri of documents.keys()) {
      if (!this.atOpening.has(uri)) {
        this.atOpening.set(uri, new Set((index.declaredOnDisk(fileOf(uri)) ?? []).map(keyOf)));
      }
    }
  }

  private isInFile(object: DeletedObject): boolean {
    const { index } = this.session;
    const key = keyOf(object);
    return index
      .objects(object.type, object.id)
      .some(({ file }) => index.declaredOnDisk(file)?.some((declared) => keyOf(declared) === key));
  }

  /** False while a document that is still open holds the object of its deleted file. */
  private isDecided({ file, object }: Found): boolean {
    const { index } = this.session;
    if (index.declaredOnDisk(file)) {
      return true; // the file is back
    }
    const others = index.objects(object.type, object.id);
    if (!others.length) {
      this.deleted.set(keyOf(object), withoutParts(object));
    }
    return !others.some((other) => other.file === file);
  }

  private forgetMarks() {
    this.run++;
    this.searched = '';
    this.searching = '';
    this.touched.clear();
    const files = [...this.marks.keys()];
    this.marks.clear();
    for (const document of this.session.documents.values()) {
      document.deletedNames = [];
    }
    this.publishMarks(files);
  }

  /** A search for the same objects goes on whatever happens meanwhile, or it would never end while somebody types. */
  private async findPlaces(missing: DeletedObject[]) {
    const objects = missing.map(keyOf).join();
    if (this.searching === objects) {
      return;
    }
    const state = this.stateFor(objects);
    const only = state === this.searched ? new Set(this.touched) : undefined;
    if (only?.size === 0) {
      return;
    }
    const run = ++this.run;
    this.searching = objects;
    this.touched.clear();
    const edits = new Map([...this.session.documents.values()].map((document) => [document, document.edits]));
    const { found, failed } = await this.search(missing, run, only);
    if (run !== this.run) {
      return;
    }
    this.searching = '';
    this.searched = failed ? '' : state;
    this.take(found, only ?? new Set([...this.marks.keys(), ...found.keys()]), edits);
    if (this.touched.size || (!failed && state !== this.stateFor(objects))) {
      this.schedule();
    }
  }

  private stateFor(objects: string) {
    return `${objects} ${this.session.index.fileGeneration}`;
  }

  private async search(missing: DeletedObject[], run: number, only: Set<string> | undefined) {
    const { index, documents, programs } = this.session;
    const objects = byIdentity(missing);
    const open = [...documents.values()].filter(({ uri }) => this.session.isCurrentSource(uri));
    const words = [...objects.values()].flatMap(({ id, name }) => [`${id}`, foldCase(name)]).filter(Boolean);
    const { uses, failed } = await findUsesInFiles(
      index,
      programs.seeker,
      {
        identity: [...objects.keys()],
        words: [...new Set(words)],
        open: new Map(open.map(({ uri, doc }) => [fileOf(uri), doc.text])),
        only,
      },
      { stopped: () => run !== this.run, progress: () => {} },
    );
    const found = new Map(uses.map(({ file, places }) => [file, places.flatMap((place) => toMarks(place, objects))]));
    return { found, failed };
  }

  private take(found: Map<string, Mark[]>, files: Set<string>, edits: Map<OpenDocument, number>) {
    const open = this.openDocuments();
    for (const file of files) {
      const document = open.get(file);
      const isClosedForGood = !document && !hasFile(uriOf(file));
      const marks = isClosedForGood ? [] : (found.get(file) ?? []);
      if (marks.length) {
        this.marks.set(file, marks);
      } else {
        this.marks.delete(file);
      }
      if (document && document.edits !== edits.get(document)) {
        this.touched.add(file); // the places are those of an older text
      } else if (document) {
        showIn(document, marks);
      }
    }
    this.publishMarks(files);
  }

  private publishMarks(files: Iterable<string>, { open: isOpenWanted = true } = {}) {
    const open = this.openDocuments();
    for (const file of files) {
      const document = open.get(file);
      if (!document) {
        const uri = uriOf(file);
        void this.session.connection.sendDiagnostics({ uri, diagnostics: this.marksIn(uri) });
      } else if (isOpenWanted) {
        this.publish(document);
      }
    }
  }

  private openDocuments() {
    return new Map([...this.session.documents.values()].map((document) => [fileOf(document.uri), document]));
  }
}

function showIn(document: OpenDocument, marks: Mark[]) {
  document.deletedNames = marks.map(({ range, object }) => ({
    start: document.offset(range.start),
    end: document.offset(range.end),
    object,
  }));
}

/** By what a place means that names them. One that writes the name of an object that is not here is known by that name alone. */
const byIdentity = (objects: Iterable<DeletedObject>): Map<string, DeletedObject> =>
  new Map(
    [...objects].flatMap((object): [string, DeletedObject][] => [
      [`object ${object.type} ${object.id}`, object],
      [`object ${object.type} ${foldCase(object.name)}`, object],
    ]),
  );

function toMarks(place: Uses['places'][number], objects: Map<string, DeletedObject>): Mark[] {
  const [line, character, length, flags, , , means = ''] = place;
  const object = objects.get(means);
  return flags & DECLARED || !object
    ? []
    : [{ range: { start: { line, character }, end: { line, character: character + length } }, object }];
}

const toDiagnostic = ({ range, object }: Mark): Diagnostic => ({
  range,
  severity: DiagnosticSeverity.Warning,
  source: 'C/AL',
  code: DELETED_OBJECT,
  message: `${titleOf(object)} was deleted, and is still named here.`,
});
