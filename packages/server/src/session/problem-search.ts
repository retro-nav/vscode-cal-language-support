import { problemsToReport } from '@cal/core';
import { SLICE_MS } from '../workspace/time-slice.ts';
import type { OpenDocument, VersionedWorkspace } from './open-document.ts';

const SETTLE_MS = 300;

/** What the search needs from the session. */
export interface SearchedSession {
  readonly documents: ReadonlyMap<string, OpenDocument>;
  readonly index: VersionedWorkspace & { readonly busy: boolean; ready(): Promise<boolean> };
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

  /** Something has changed: this document, or what is known of the others. */
  schedule(uri = this.latest) {
    this.stop();
    this.latest = uri;
    this.timer = setTimeout(() => this.searchAll(this.run).catch(this.reportFailure), SETTLE_MS);
  }

  stop() {
    this.run++;
    clearTimeout(this.timer);
  }

  private async searchAll(run: number) {
    const { index } = this.session;
    if (index.busy) {
      return; // the end of reading schedules again
    }
    if (!(await index.ready())) {
      this.forgetAll();
      return;
    }
    this.sliceStart = performance.now();
    for (const document of this.inOrder()) {
      if (!(await this.search(document, run))) {
        return;
      }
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
  private async search(document: OpenDocument, run: number): Promise<boolean> {
    const { index } = this.session;
    const generation = index.currentGeneration();
    if (document.isSearched(generation)) {
      return true;
    }
    const found = [];
    for (const problems of problemsToReport(document.doc, document.meanings(index))) {
      found.push(...problems);
      if (!(await this.mayGoOn(run))) {
        return false;
      }
    }
    document.keepProblems(found, generation);
    this.publish(document);
    return true;
  }

  /** Lets keys through when the slice is over. One slice may hold several small documents. */
  private async mayGoOn(run: number): Promise<boolean> {
    if (performance.now() - this.sliceStart < SLICE_MS) {
      return true;
    }
    await new Promise(setImmediate);
    this.sliceStart = performance.now();
    return run === this.run && !this.session.index.busy;
  }
}
