import { problemsToReport } from '@cal/core';
import type { Index } from '../workspace/index.ts';
import { SLICE_MS } from '../workspace/time-slice.ts';
import type { OpenDocument } from './open-document.ts';

const SETTLE_MS = 300;

/** What the search needs from the session. */
export interface SearchedSession {
  readonly documents: ReadonlyMap<string, OpenDocument>;
  readonly index: Index;
  isCurrentSource(uri: string): boolean;
}

/**
 * Looks for problems that depend on what names mean, in all open documents. It waits until the user stops typing and the workspace
 * is read, and works in slices: so it never delays a key (Q-PER-1).
 */
export class ProblemSearch {
  private readonly session: SearchedSession;
  private readonly publish: (document: OpenDocument) => void;
  private timer: NodeJS.Timeout | undefined;
  /** Grows with each search; an older one that still runs sees it and ends. */
  private run = 0;

  constructor(session: SearchedSession, publish: (document: OpenDocument) => void) {
    this.session = session;
    this.publish = publish;
  }

  /** Something has changed. */
  schedule() {
    this.stop();
    this.timer = setTimeout(() => void this.searchAll(this.run), SETTLE_MS);
  }

  stop() {
    this.run++;
    clearTimeout(this.timer);
  }

  private async searchAll(run: number) {
    // While files are missing, an object may exist twice without our knowing it (SEM-100). The end of reading schedules again.
    if (!(await this.session.index.ready())) {
      return;
    }
    for (const document of [...this.session.documents.values()]) {
      if (run !== this.run) {
        return;
      }
      if (this.session.isCurrentSource(document.uri)) {
        await this.search(document, run);
      }
    }
  }

  private async search(document: OpenDocument, run: number) {
    const { index } = this.session;
    const generation = index.currentGeneration();
    if (document.isSearched(generation)) {
      return;
    }
    const found = [];
    let sliceStart = performance.now();
    for (const problems of problemsToReport(document.doc, document.meanings(index))) {
      found.push(...problems);
      if (performance.now() - sliceStart < SLICE_MS) {
        continue;
      }
      await new Promise(setImmediate);
      if (run !== this.run) {
        return;
      }
      sliceStart = performance.now();
    }
    document.keepProblems(found, generation);
    this.publish(document);
  }
}
