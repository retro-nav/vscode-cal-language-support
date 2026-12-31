import { type FindingKey, isAboutProject } from '@cal/core';
import { type FoundInProject, type Project, type UnusedInProject, withUnused } from '@cal/workspace';
import { tellExtension } from '../messages.ts';
import type { UnusedNews } from '../protocol.ts';
import { notAbleBy } from './not-able.ts';
import type { Workbench } from './workbench.ts';
import { type UnusedSearch, reasonFor } from './unused-search.ts';

export interface FoundUnused {
  unused: readonly UnusedInProject[];
  /** In the order of every other search. */
  keys: FindingKey[];
  stamps: FoundInProject['stamps'];
}
/** A check whose result somebody has seen, but for what nothing uses. */
interface Waiting {
  check: number;
  project: Project;
  take(found: FoundUnused): void;
}

/** The search for unused code after a check, in a pass of its own, because nobody should wait for it (specs/006). */
export class UnusedAfterCheck {
  private readonly workbench: Workbench;
  private readonly unusedSearch: UnusedSearch;
  private waiting: Waiting | undefined;
  /** Grows when the search has to end; one that still runs sees it. */
  private run = 0;

  constructor(workbench: Workbench, unusedSearch: UnusedSearch) {
    this.workbench = workbench;
    this.unusedSearch = unusedSearch;
  }

  start(waiting: Waiting) {
    this.waiting = waiting;
    this.resume();
  }

  /** Ends the search. Whoever waits for it still does. */
  pause() {
    this.run++;
  }

  /** Begins again after `pause`, if somebody waits. */
  resume() {
    const { waiting, workbench } = this;
    if (waiting) {
      this.search(waiting).catch((error) => workbench.logFailure('The search for unused code', error));
    }
  }

  /** Nobody waits any more. */
  forget() {
    this.pause();
    this.waiting = undefined;
  }

  private async search({ check, project, take }: Waiting) {
    const run = ++this.run;
    const { baselineFile, connection } = this.workbench;
    const asker = { stopped: () => run !== this.run, progress: () => {} };
    const searched = await this.unusedSearch.find(project, asker).catch(notAbleBy);
    if (run !== this.run) {
      return;
    }
    this.waiting = undefined;
    const tell = (news: UnusedNews) => tellExtension(connection, 'cal/project/unusedSearched', news);
    if ('outcome' in searched) {
      tell(searched);
      return;
    }
    const { unused, failed, stamps } = searched;
    if (!unused) {
      tell({ outcome: 'notAble', reason: reasonFor(failed) });
      return;
    }
    const keys = withUnused([], unused).flatMap(({ findings }) => findings.map(({ key }) => key));
    take({ unused, keys, stamps });
    const { accepted } = baselineFile;
    const isNew = accepted.compare(keys).isNew.filter(Boolean).length;
    tell({ outcome: 'found', check, isNew, unneeded: accepted.countOf(isAboutProject) - (keys.length - isNew) });
  }
}
