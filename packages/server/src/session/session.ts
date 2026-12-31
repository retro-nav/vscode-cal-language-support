import { SLICE_MS } from './time-slice.ts';
import type { Binding, ObjectDeclaration } from '@cal/core';
import type { CancellationToken, Connection, Position } from 'vscode-languageserver/node';
import { type CheckPrograms, Index, fileOf } from '@cal/workspace';
import type { OpenDocument } from './open-document.ts';
import { BaselineFile } from './baseline-file.ts';
import { UseCounts } from '../search/use-counts.ts';
import { DeletedObjects } from './deleted-objects.ts';
import { ProblemSearch } from './problem-search.ts';
import { showProgress } from './progress.ts';
import { ProjectCheck } from './project-check.ts';
import { Refresher } from './refresher.ts';
import { RuleFiles } from './rule-files.ts';
import { UnusedSearch } from './unused-search.ts';
import {
  type ClientSupport,
  type Settings,
  type WrittenSettings,
  readClientSupport,
  readSettings,
} from './settings.ts';

/** An answer waits this long for the index at most (Q-PER-5). */
export const MAX_WAIT_MS = 1500;

export interface ThreadPrograms extends CheckPrograms {
  /** Looks for uses. */
  seeker: string;
}
export interface TextPlace {
  textDocument: { uri: string };
  position: Position;
}
export interface NamedPlace {
  document: OpenDocument;
  name: Binding;
  /** Every file had been read when the answer was found. */
  isComplete: boolean;
}

/** What all requests of one editor share: its open documents, its settings, and the index of its workspace. */
export class Session {
  readonly connection: Connection;
  readonly programs: ThreadPrograms;
  /** Work that is over sooner, in milliseconds, shows no progress. */
  readonly patience: number;
  readonly documents = new Map<string, OpenDocument>();
  readonly refresher: Refresher;
  readonly problemSearch: ProblemSearch;
  readonly deletedObjects: DeletedObjects;
  readonly projectCheck = new ProjectCheck(this);
  readonly unusedSearch = new UnusedSearch(this);
  readonly useCounts = new UseCounts(this);
  readonly ruleFiles: RuleFiles;
  readonly baselineFile: BaselineFile;
  /** The settings of the editor, as they came. */
  written: WrittenSettings = {};
  /** What counts, with what the rule file says. */
  settings: Settings = readSettings();
  support: ClientSupport = readClientSupport();
  folders: string[] = [];
  /** The settings with which the workspace was read last. */
  private readAs = '';
  private readonly publish: (document: OpenDocument) => void;
  index: Index;

  constructor(
    connection: Connection,
    programs: ThreadPrograms,
    patience: number,
    publish: (session: Session, document: OpenDocument) => void,
  ) {
    this.connection = connection;
    this.programs = programs;
    this.patience = patience;
    this.publish = (document) => publish(this, document);
    this.index = new Index(programs.worker);
    this.refresher = new Refresher(
      connection,
      () => this.support,
      () => (this.documents.size ? this.index.currentGeneration() : undefined),
    );
    this.ruleFiles = new RuleFiles(connection, () => this.localFolders());
    this.baselineFile = new BaselineFile(connection, () => this.projectFolders());
    this.deletedObjects = new DeletedObjects(this, this.publish);
    this.problemSearch = new ProblemSearch(this, this.publish, (error) =>
      connection.console.error(`The search for problems failed: ${error instanceof Error ? error.stack : error}`),
    );
  }

  /** The place of the cache comes with the first message, so the index that keeps one is made then. */
  useCache(folder: string | undefined) {
    let reportProgress = () => {};
    const index = new Index(
      this.programs.worker,
      () => {
        reportProgress();
        if (!index.busy) {
          this.refresher.schedule();
          this.problemSearch.schedule();
          this.deletedObjects.schedule();
          if (index.status.state === 'ready') {
            this.ruleFiles.filesRead(index.paths(), index.unread());
          }
        }
      },
      folder,
    );
    this.index = index;
    reportProgress = showProgress(this.connection, index, () => this.support.progress);
  }

  /** After other settings: reads again only if they change which files are read, or how. */
  readWorkspaceIfChanged() {
    if (this.readingKey !== this.readAs) {
      this.readWorkspace();
    }
  }

  private get readingKey(): string {
    return `${this.settings.encoding} ${this.ruleFiles.choiceKey}`;
  }

  readWorkspace({ again = false } = {}) {
    this.readAs = this.readingKey;
    void this.index.start(this.localFolders(), {
      encoding: this.settings.encoding,
      choice: this.ruleFiles.choice,
      anew: again,
    });
  }

  /** Folders that are not on this computer cannot be read from here; what is open in them is known all the same. */
  localFolders(): string[] {
    return [...new Set(this.folders.filter((folder) => fileOf(folder) !== folder).map(fileOf))];
  }

  /** Where files of the project may stand: beside the rule file, or without one in any folder. */
  private projectFolders(): string[] {
    const { folder } = this.ruleFiles;
    return folder === undefined ? this.localFolders() : [folder];
  }

  /** The folder that a build server would check: rule file and baseline speak only for it. */
  get projectFolder(): string | undefined {
    return this.ruleFiles.folder ?? this.baselineFile.folder ?? this.localFolders()[0];
  }

  /** All that is known to be wrong in a file that is not open. An open document shows its problems itself. */
  publishClosedFile(uri: string) {
    if (!this.documentOf(uri)) {
      const diagnostics = [...this.deletedObjects.marksIn(uri), ...this.projectCheck.diagnosticsIn(uri)];
      void this.connection.sendDiagnostics({ uri, diagnostics });
    }
  }

  /** After a check of the project. An open document takes only what it cannot find itself. */
  publishCheckedFile(uri: string) {
    const document = this.documentOf(uri);
    if (!document) {
      this.publishClosedFile(uri);
      return;
    }
    const unused = this.projectCheck.unusedIn(document);
    if (unused.length || document.unused.length) {
      document.unused = unused;
      this.publish(document);
    }
  }

  private documentOf(uri: string): OpenDocument | undefined {
    return [...this.documents.values()].find((open) => fileOf(open.uri) === fileOf(uri));
  }

  /** The old side of a comparison is a document too, but nothing of it is true now. */
  isCurrentSource(uri: string): boolean {
    const scheme = uri.slice(0, uri.indexOf(':') + 1);
    return scheme === 'file:' || scheme === 'untitled:' || this.folders.some((folder) => folder.startsWith(scheme));
  }

  /** The object that holds a place, as it is declared in the open text. */
  objectAt(document: OpenDocument, offset: number): ObjectDeclaration | undefined {
    const [part] = document.meanings(this.index).parts(offset, offset);
    return part?.declared;
  }

  /** The name at a place. Waits for the index only when the answer depends on what is not known yet (Q-PER-5). */
  async nameAt(place: TextPlace, token: CancellationToken): Promise<NamedPlace | undefined> {
    const found = this.nameNow(place);
    const mayImprove = found !== undefined && isUnsettled(found.name);
    const isComplete = await this.index.ready(mayImprove ? MAX_WAIT_MS : 0);
    if (token.isCancellationRequested) {
      return undefined;
    }
    const answer = mayImprove ? this.nameNow(place) : found;
    return answer && { ...answer, isComplete };
  }

  /** Runs a long search in an open document in slices, so that typing goes on (Q-PER-4). Undefined when nobody wants it any more. */
  async collect(
    document: OpenDocument,
    pieces: Iterable<Binding[]>,
    token: CancellationToken,
  ): Promise<Binding[] | undefined> {
    const { edits } = document;
    const found: Binding[] = [];
    let sliceStart = performance.now();
    for (const piece of pieces) {
      found.push(...piece);
      if (performance.now() - sliceStart < SLICE_MS) {
        continue;
      }
      await new Promise(setImmediate);
      const hasChanged = document.edits !== edits || this.documents.get(document.uri) !== document;
      if (token.isCancellationRequested || hasChanged) {
        return undefined;
      }
      sliceStart = performance.now();
    }
    return found;
  }

  private nameNow({ textDocument, position }: TextPlace): Omit<NamedPlace, 'isComplete'> | undefined {
    const document = this.documents.get(textDocument.uri);
    const name = document?.meanings(this.index).at(document.offset(position));
    return document && name && { document, name };
  }
}

function isUnsettled({ unsure, meaning }: Binding): boolean {
  return (
    !!unsure ||
    meaning.is === 'unknown' ||
    meaning.is === 'no member' ||
    (meaning.is === 'object' && meaning.object === undefined)
  );
}
