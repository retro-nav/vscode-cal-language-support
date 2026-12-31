import { SLICE_MS } from './time-slice.ts';
import { type Baseline, FindingKeys, problemsToReport } from '@cal/core';
import { withKeys } from './accepted-problems.ts';
import { fileOf } from '@cal/workspace';
import type { FoundProblem, OpenDocument, VersionedWorkspace } from './open-document.ts';
import type { Settings } from './settings.ts';

const SETTLE_MS = 300;
/** How long to wait at a time while files are read. */
const READING_MS = 1000;

/** What the search needs from the session. */
export interface SearchedSession {
  readonly documents: ReadonlyMap<string, OpenDocument>;
  readonly index: VersionedWorkspace & {
    readonly busy: boolean;
    ready(wait?: number): Promise<boolean>;
    includes(file: string): boolean;
  };
  readonly settings: Pick<Settings, 'testCode' | 'rules' | 'languages'>;
  readonly baselineFile: { readonly accepted: Baseline };
  isCurrentSource(uri: string): boolean;
}

/**
 * Looks for problems that depend on what names mean, in all open documents. It waits until the user stops typing and the workspace
 * is read, and works in slices: so it never delays a key (Q-PER-1).
 */
export class ProblemSearch {
  private readonly session: SearchedSession;
  private readonly publish: (document: OpenDocument) => void;
  private readonly reportFailure: (error: unknown) => void;
  private timer: NodeJS.Timeout | undefined;
  /** Grows with each search; an older one that still runs sees it and ends. */
  private run = 0;
  /** The state of the workspace that the running search is about. */
  private searching: number | undefined;
  private sliceStart = 0;
  /** The document that was opened or changed last: the user looks at it. */
  private latest = '';

  constructor(
    session: SearchedSession,
    publish: (document: OpenDocument) => void,
    reportFailure: (error: unknown) => void,
  ) {
    this.session = session;
    this.publish = publish;
    this.reportFailure = reportFailure;
  }

  /** The user opened, changed or closed a document. */
  documentChanged(uri = this.latest) {
    this.stop();
    if (this.session.isCurrentSource(uri)) {
      this.latest = uri;
    }
    this.schedule();
  }

  /** What was found before may be judged differently now. */
  settingsChanged() {
    for (const document of this.session.documents.values()) {
      document.searchAgain();
    }
    this.documentChanged();
  }

  /** Something happened to files. A search that runs goes on unless it was important, or a large document would never be ready. */
  schedule() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.start(), SETTLE_MS);
  }

  stop() {
    this.run++;
    this.searching = undefined;
    clearTimeout(this.timer);
  }

  private start() {
    const { index } = this.session;
    if (index.busy || this.searching === index.currentGeneration()) {
      return; // the end of reading schedules again
    }
    this.run++;
    this.searchAll(this.run).catch(this.reportFailure);
  }

  private async searchAll(run: number) {
    const { index } = this.session;
    if (!(await index.ready())) {
      this.forgetAll();
      return;
    }
    const generation = index.currentGeneration();
    this.searching = generation;
    this.sliceStart = performance.now();
    for (const document of this.inOrder()) {
      if (!document.isSearched(generation) && !(await this.search(document, run, generation))) {
        break;
      }
    }
    if (run !== this.run) {
      return;
    }
    this.searching = undefined;
    if (!index.busy && !(await index.ready())) {
      this.forgetAll(); // stopped meanwhile
    }
  }

  /** The user stopped the reading: an object may exist twice without our knowing it, so nothing is certain any more (SEM-100). */
  private forgetAll() {
    for (const document of this.session.documents.values()) {
      if (document.problemsOfMeaning.length) {
        document.forgetProblems();
        this.publish(document);
      }
    }
  }

  /** The latest first; then small ones before large ones, which would keep them waiting. */
  private inOrder(): OpenDocument[] {
    const rank = ({ uri, doc }: OpenDocument) => (uri === this.latest ? 0 : doc.text.length);
    return [...this.session.documents.values()]
      .filter(({ uri }) => this.session.isCurrentSource(uri))
      .sort((a, b) => rank(a) - rank(b));
  }

  /** False when something has changed meanwhile, so that the search is over. */
  private async search(document: OpenDocument, run: number, generation: number): Promise<boolean> {
    const found: FoundProblem[] = [];
    const { index, settings } = this.session;
    const { testCode, languages } = settings;
    const { accepted } = this.session.baselineFile;
    const keys = new FindingKeys(document.doc);
    const rules = this.isChecked(document.uri) ? settings.rules : undefined;
    try {
      for (const problems of problemsToReport(document.doc, document.meanings(index), { testCode, rules, languages })) {
        found.push(...withKeys(problems, keys, accepted));
        if (!(await this.mayGoOn(run, generation))) {
          return false;
        }
      }
    } catch (error) {
      this.reportFailure(error); // the other documents still get theirs
    }
    document.keepProblems(found, generation);
    this.publish(document);
    return true;
  }

  /** The build server checks no other files, so no code rule counts in them (Q-COR-5). What was never saved has no place yet. */
  private isChecked(uri: string): boolean {
    return uri.startsWith('untitled:') || this.session.index.includes(fileOf(uri));
  }

  /** Lets keys through when the slice is over, and waits while files are read. One slice may hold several small documents. */
  private async mayGoOn(run: number, generation: number): Promise<boolean> {
    if (performance.now() - this.sliceStart < SLICE_MS) {
      return true;
    }
    const { index } = this.session;
    await new Promise(setImmediate);
    while (run === this.run && index.busy) {
      await index.ready(READING_MS);
    }
    this.sliceStart = performance.now();
    return run === this.run && (await index.ready()) && index.currentGeneration() === generation;
  }
}
