import type { CancellationToken } from 'vscode-languageserver/node';
import type { OpenDocument } from '../session/open-document.ts';
import type { Session } from '../session/session.ts';
import { fileOf } from '../workspace/index.ts';
import { readSource } from '../workspace/source.ts';
import { type CountsByFile, findUsesInFiles } from './uses.ts';

/** The editor asks for each visible lens by itself; those that come within this time are counted together, in milliseconds. */
const COLLECT_MS = 100;
/** How long to wait at a time while files are read. */
const READING_MS = 1000;

/** Counting for one screen takes a second of processor time for every 4 MB: in more than this, only somebody who asks for uses gets them. */
const MAX_COUNTED_BYTES = 50e6;

export interface UseCount {
  uses: number;
  files: number;
}
export interface WantedCount {
  identity: string;
  words: string[];
  /** The file of the document that asks, or its address when it has none. */
  file: string;
  /** Nothing outside of that file can name it. */
  isPrivate: boolean;
}
interface Waiting {
  wanted: WantedCount;
  token: CancellationToken;
  answer(count: UseCount | undefined): void;
}
type ByFile = ReadonlyMap<string, number>;

/**
 * How often things are used in the workspace, for lenses (F-LNS-1). Everything that is asked for together is counted in one search, and one
 * search runs at a time. A number stays until a file changes on the disk: counting again after every key would keep the computer busy.
 */
export class UseCounts {
  private readonly session: Session;
  private known = new Map<string, ByFile>();
  private knownFor = '';
  /** Grows when the numbers may be wrong although no file has changed. */
  private forgotten = 0;
  private waiting: Waiting[] = [];
  private timer: NodeJS.Timeout | undefined;
  private isSearching = false;
  private isStopped = false;

  constructor(session: Session) {
    this.session = session;
  }

  /** The workspace is too large to count without being asked. */
  get isTooMuch(): boolean {
    return this.session.index.bytes > MAX_COUNTED_BYTES;
  }

  /** Undefined when nobody can say: the workspace is too large or is not read, a file could not be, or the search was stopped. */
  count(wanted: WantedCount, token: CancellationToken): Promise<UseCount | undefined> {
    this.forgetOld();
    const known = this.known.get(wanted.identity);
    if (known || this.isStopped) {
      return Promise.resolve(known && this.countFor(wanted, known));
    }
    return new Promise((answer) => {
      this.waiting.push({ wanted, token, answer });
      this.schedule();
    });
  }

  /** A text that no search has read, because it is in no file of the workspace. */
  documentOpened({ uri }: OpenDocument) {
    if (this.session.isCurrentSource(uri) && !this.session.index.declaredOnDisk(fileOf(uri))) {
      this.forgotten++;
    }
  }

  /** What was counted in the document may not be in its file. A document can differ from it without an edit: the editor restores unsaved text. */
  documentClosed(document: OpenDocument) {
    if (this.session.isCurrentSource(document.uri) && (document.edits || !this.isAsOnDisk(document))) {
      this.forgotten++;
    }
  }

  private isAsOnDisk({ uri, doc }: OpenDocument): boolean {
    const { index } = this.session;
    const file = fileOf(uri);
    if (!index.declaredOnDisk(file)) {
      return false;
    }
    try {
      return readSource(file, index.codePage).text === doc.text;
    } catch {
      return false; // no longer there, or not to be read
    }
  }

  stop() {
    this.isStopped = true;
    clearTimeout(this.timer);
    for (const { answer } of this.waiting.splice(0)) {
      answer(undefined);
    }
  }

  private get state() {
    return `${this.session.index.fileGeneration} ${this.forgotten}`;
  }

  private forgetOld() {
    const { state } = this;
    if (state !== this.knownFor) {
      this.known = new Map();
      this.knownFor = state;
    }
  }

  private schedule() {
    if (!this.isSearching) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => void this.search(), COLLECT_MS);
    }
  }

  /** As in the list of references: of the documents without a file only the one that asks counts. */
  private countFor({ file, isPrivate }: WantedCount, byFile: ByFile): UseCount {
    const isElsewhere = (other: string) => isPrivate || (this.session.documents.has(other) && fileOf(other) === other);
    const counts = [...byFile].filter(([other]) => other === file || !isElsewhere(other)).map(([, uses]) => uses);
    return { uses: counts.reduce((sum, uses) => sum + uses, 0), files: counts.length };
  }

  private async search() {
    this.isSearching = true;
    const asked = this.waiting.splice(0);
    let counts: CountsByFile | undefined;
    try {
      counts = await this.countAll(asked);
    } catch (error) {
      this.session.connection.console.error(`Counting uses failed: ${error}`);
    }
    for (const { wanted, answer } of asked) {
      answer(counts && this.countFor(wanted, counts.get(wanted.identity) ?? new Map()));
    }
    this.isSearching = false;
    if (this.waiting.length && !this.isStopped) {
      this.schedule();
    }
  }

  /** What changes meanwhile makes the numbers old, not worthless: they are given, but not kept. */
  private async countAll(asked: Waiting[]): Promise<CountsByFile | undefined> {
    const { index, documents, programs } = this.session;
    const isUnwanted = () => this.isStopped || asked.every(({ token }) => token.isCancellationRequested);
    while (index.busy && !isUnwanted()) {
      await index.ready(READING_MS);
    }
    if (isUnwanted() || !(await index.ready()) || index.status.failed || this.isTooMuch) {
      return undefined;
    }
    this.forgetOld();
    const { state } = this;
    const open = [...documents.values()].filter(({ uri }) => this.session.isCurrentSource(uri));
    const identities = new Set(asked.map(({ wanted }) => wanted.identity));
    const { counts, failed } = await findUsesInFiles(
      index,
      programs.seeker,
      {
        identity: [...identities],
        counts: true,
        words: [...new Set(asked.flatMap(({ wanted }) => wanted.words))],
        open: new Map(open.map(({ uri, doc }) => [fileOf(uri), doc.text])),
      },
      { stopped: isUnwanted, progress: () => {} },
    );
    if (failed || isUnwanted()) {
      return undefined;
    }
    if (state === this.state && state === this.knownFor) {
      for (const identity of identities) {
        this.known.set(identity, counts.get(identity) ?? new Map());
      }
    }
    return counts;
  }
}
