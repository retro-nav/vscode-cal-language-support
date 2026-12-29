import { foldCase } from '@cal/core';
import { type Diagnostic, DiagnosticSeverity } from 'vscode-languageserver/node';
import { uriOf } from '../search/location.ts';
import { titleOf } from '../search/symbol-search.ts';
import type { Uses } from '../search/seeker.ts';
import { DECLARED } from '../search/use-flags.ts';
import { findUsesInFiles } from '../search/uses.ts';
import { fileOf } from '../workspace/index.ts';
import { isInside } from '../workspace/paths.ts';
import { readSource } from '../workspace/source.ts';
import type { OpenDocument } from './open-document.ts';
import type { Session } from './session.ts';

const SETTLE_MS = 300;
export const DELETED_OBJECT = 'deleted-object';

interface Deleted {
  type: string;
  id: number;
  name: string;
}
const keyOf = ({ type, id }: Deleted) => `${type} ${id}`;

/**
 * Objects that somebody deleted in the editor, and the places that still name them (F-WSP-11). They stay marked until the object is back or
 * the place no longer names it. What is only gone from the disk, as after a branch switch, marks nothing.
 */
export class DeletedObjects {
  private readonly session: Session;
  private readonly publish: (document: OpenDocument) => void;
  private readonly deleted = new Map<string, Deleted>();
  /** What the editor is about to delete: files are gone only later, or not at all. */
  private readonly leaving = new Map<string, Deleted>();
  /** The objects of each open document when somebody last looked. */
  private readonly seen = new Map<string, Deleted[]>();
  private marks = new Map<string, Diagnostic[]>();
  private timer: NodeJS.Timeout | undefined;
  private searched = '';
  /** Grows with each search; an older one that still runs sees it and ends. */
  private run = 0;

  constructor(session: Session, publish: (document: OpenDocument) => void) {
    this.session = session;
    this.publish = publish;
  }

  marksIn(uri: string): Diagnostic[] {
    return this.session.settings.problemsOff.has(DELETED_OBJECT) ? [] : (this.marks.get(fileOf(uri)) ?? []);
  }

  filesWillGo(uris: string[]) {
    const paths = uris.map(fileOf);
    for (const { file, object } of this.session.index.all()) {
      if (paths.some((path) => file === path || isInside(file, path))) {
        const { type, id, name } = object;
        this.leaving.set(keyOf(object), { type, id, name });
      }
    }
  }

  /** Something changed, in a document or on the disk. */
  schedule() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.look().catch((error) =>
        this.session.connection.console.error(`Looking for deleted objects failed: ${error}`),
      );
    }, SETTLE_MS);
  }

  stop() {
    this.run++;
    clearTimeout(this.timer);
  }

  private async look() {
    const { index } = this.session;
    if (index.busy) {
      return; // the end of reading schedules again
    }
    this.lookAtDocuments();
    for (const [key, object] of this.leaving) {
      if (!index.object(object.type, object.id)) {
        this.deleted.set(key, object);
        this.leaving.delete(key);
      }
    }
    for (const [key, { type, id }] of this.deleted) {
      if (index.object(type, id)) {
        this.deleted.delete(key);
      }
    }
    await this.findPlaces();
  }

  private lookAtDocuments() {
    const { documents, index } = this.session;
    for (const uri of this.seen.keys()) {
      if (!documents.has(uri)) {
        this.seen.delete(uri);
      }
    }
    for (const [uri, document] of documents) {
      if (!this.session.isCurrentSource(uri)) {
        continue;
      }
      const now = document.objects().map(({ type, id, name }) => ({ type, id, name }));
      const gone = (this.seen.get(uri) ?? []).filter(({ type, id }) => !index.object(type, id));
      if (gone.length && !isAsOnDisk(document, index.codePage)) {
        for (const object of gone) {
          this.deleted.set(keyOf(object), object);
        }
      }
      this.seen.set(uri, now);
    }
  }

  private async findPlaces() {
    const { index, documents } = this.session;
    const state = `${[...this.deleted.keys()].join()} ${index.currentGeneration()}`;
    if (state === this.searched || (!this.deleted.size && !this.marks.size)) {
      return;
    }
    const run = ++this.run;
    const objects = byIdentity(this.deleted.values());
    const { uses, failed } = objects.size ? await this.search(objects, run) : { uses: [], failed: 0 };
    if (run !== this.run) {
      return;
    }
    this.searched = failed ? '' : state;
    const before = this.marks;
    this.marks = new Map(uses.map(({ file, places }) => [file, places.flatMap((place) => toMarks(place, objects))]));
    const open = new Map([...documents.values()].map((document) => [fileOf(document.uri), document]));
    for (const file of new Set([...before.keys(), ...this.marks.keys()])) {
      const document = open.get(file);
      if (document) {
        this.publish(document);
      } else {
        const uri = uriOf(file);
        void this.session.connection.sendDiagnostics({ uri, diagnostics: this.marksIn(uri) });
      }
    }
  }

  private search(objects: Map<string, Deleted>, run: number) {
    const { index, documents, programs } = this.session;
    const open = [...documents.values()].filter(({ uri }) => uri.startsWith('file:'));
    const words = [...objects.values()].flatMap(({ id, name }) => [`${id}`, foldCase(name)]).filter(Boolean);
    return findUsesInFiles(
      index,
      programs.seeker,
      {
        identity: [...objects.keys()],
        words: [...new Set(words)],
        open: new Map(open.map(({ uri, doc }) => [fileOf(uri), doc.text])),
      },
      { stopped: () => run !== this.run, progress: () => {} },
    );
  }
}

/** By what a place means that names them. One that writes the name of an object that is not here is known by that name alone. */
const byIdentity = (objects: Iterable<Deleted>): Map<string, Deleted> =>
  new Map(
    [...objects].flatMap((object): [string, Deleted][] => [
      [`object ${object.type} ${object.id}`, object],
      [`object ${object.type} ${foldCase(object.name)}`, object],
    ]),
  );

function toMarks(place: Uses['places'][number], objects: Map<string, Deleted>): Diagnostic[] {
  const [line, character, length, flags, , , means = ''] = place;
  const object = objects.get(means);
  if (flags & DECLARED || !object) {
    return [];
  }
  return [
    {
      range: { start: { line, character }, end: { line, character: character + length } },
      severity: DiagnosticSeverity.Warning,
      source: 'C/AL',
      code: DELETED_OBJECT,
      message: `${titleOf(object)} was deleted, and is still named here.`,
    },
  ];
}

/** Then somebody else changed the file, and the editor only shows it. */
function isAsOnDisk({ uri, doc }: OpenDocument, encoding: string | undefined): boolean {
  if (!uri.startsWith('file:')) {
    return false;
  }
  try {
    return readSource(fileOf(uri), encoding).text === doc.text;
  } catch {
    return false; // no file any more, but the text was changed here
  }
}
