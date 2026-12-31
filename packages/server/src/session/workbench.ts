import type { Binding, ObjectDeclaration } from '@cal/core';
import type { CancellationToken, Connection, Position } from 'vscode-languageserver/node';
import { type CheckPrograms, Index, fileOf } from '@cal/workspace';
import { BaselineFile } from './baseline-file.ts';
import type { OpenDocument } from './open-document.ts';
import { longWork } from './progress.ts';
import { RuleFiles } from './rule-files.ts';
import {
  type ClientSupport,
  type Settings,
  type WrittenSettings,
  readClientSupport,
  readSettings,
} from './settings.ts';
import { SLICE_MS } from './time-slice.ts';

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

/** What every part of the server works with: the open documents, the settings, the files of the project and the index of the workspace. It knows none of the parts. */
export class Workbench {
  readonly connection: Connection;
  readonly programs: ThreadPrograms;
  /** Work that is over sooner, in milliseconds, shows no progress. */
  private readonly patience: number;
  readonly documents = new Map<string, OpenDocument>();
  readonly ruleFiles: RuleFiles;
  readonly baselineFile: BaselineFile;
  /** The settings of the editor, as they came. */
  written: WrittenSettings = {};
  /** What counts, with what the rule file says. */
  settings: Settings = readSettings();
  support: ClientSupport = readClientSupport();
  folders: string[] = [];
  index: Index;

  constructor(connection: Connection, programs: ThreadPrograms, patience: number) {
    this.connection = connection;
    this.programs = programs;
    this.patience = patience;
    this.index = new Index(programs.worker);
    this.ruleFiles = new RuleFiles(connection, () => this.localFolders());
    this.baselineFile = new BaselineFile(connection, () => this.projectFolders());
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

  documentOf(uri: string): OpenDocument | undefined {
    return [...this.documents.values()].find((open) => fileOf(open.uri) === fileOf(uri));
  }

  /** The old side of a comparison is a document too, but nothing of it is true now. */
  isCurrentSource(uri: string): boolean {
    const scheme = uri.slice(0, uri.indexOf(':') + 1);
    return scheme === 'file:' || scheme === 'untitled:' || this.folders.some((folder) => folder.startsWith(scheme));
  }

  /** The open texts by file, as they are now, for a search that must not read the older ones on the disk. */
  currentTexts(): Map<string, string> {
    const open = [...this.documents.values()].filter(({ uri }) => this.isCurrentSource(uri));
    return new Map(open.map(({ uri, doc }) => [fileOf(uri), doc.text]));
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

  /** Shows in the editor how far a piece of work is that somebody waits for. */
  longWork = (title: string) => longWork(this.connection, title, this.support.progress, this.patience);

  /** Work in the background that nobody waits for has failed: only the log can say so. */
  logFailure(what: string, error: unknown) {
    this.connection.console.error(`${what} failed: ${error instanceof Error ? error.stack : error}`);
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
