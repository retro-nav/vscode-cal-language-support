import { isOurThing } from '@cal/core';
import {
  CHANGED,
  type FoundInProject,
  NotAbleToCheck,
  type Project,
  type UnusedInProject,
  type WorkControl,
  readProject,
  searchProject,
} from '@cal/workspace';
import { uriOf } from '../search/location.ts';
import { longWork } from './progress.ts';
import type { Session } from './session.ts';

/** Something that nothing uses, for the list of the editor. */
export interface ListedThing extends Pick<UnusedInProject, 'kind' | 'object' | 'id' | 'name' | 'state' | 'kept'> {
  /** Which of `files` it stands in. */
  file: number;
  line: number;
  character: number;
  length: number;
  /** By the numbers of the project (F-WSP-12). */
  isOurs: boolean;
}
export type UnusedAnswer =
  | { outcome: 'found'; files: string[]; things: ListedThing[] }
  | { outcome: 'stopped' }
  | { outcome: 'notAble'; reason: string };

interface Running {
  found: Promise<FoundInProject>;
  /** Everybody who waits for it. It ends early when nobody wants it any more. */
  askers: Set<WorkControl>;
}

/** Somebody may save a file while it runs: then it begins again, but not for ever. */
const MOST_TRIES = 3;
/** Of the files that could not be read. */
const MOST_NAMED = 3;

/** Searches a whole project for what nothing uses. Who asks while such a search runs already, waits for that one. */
export class UnusedSearch {
  private readonly session: Session;
  private running: Running | undefined;

  constructor(session: Session) {
    this.session = session;
  }

  async find(project: Project, asker: WorkControl): Promise<FoundInProject> {
    this.running ??= this.start(project);
    this.running.askers.add(asker);
    return this.running.found;
  }

  /** The project is another one now: who asks next begins anew. */
  forget() {
    this.running = undefined;
  }

  /** Somebody waits for the list, and sees how far it is (F-USE-1). */
  async list(): Promise<UnusedAnswer> {
    const { connection, projectFolder, support, patience } = this.session;
    if (projectFolder === undefined) {
      return { outcome: 'notAble', reason: 'Open the folder of the project first.' };
    }
    const progress = longWork(connection, 'Searching for unused code', support.progress, patience);
    try {
      const { stopped, report } = progress;
      const { unused, failed } = await this.find(readProject(projectFolder), { stopped, progress: report });
      if (stopped()) {
        return { outcome: 'stopped' };
      }
      return unused ? this.listOf(unused) : { outcome: 'notAble', reason: reasonFor(failed) };
    } catch (error) {
      if (error instanceof NotAbleToCheck) {
        return { outcome: 'notAble', reason: error.message };
      }
      throw error;
    } finally {
      progress.done();
    }
  }

  private start(project: Project): Running {
    const askers = new Set<WorkControl>();
    const isUnwanted = () => askers.size > 0 && [...askers].every(({ stopped }) => stopped());
    const end = () => {
      if (this.running?.askers === askers) {
        this.running = undefined;
      }
    };
    let isStopped = false;
    const found = this.search(project, {
      stopped: () => {
        if (!isStopped && isUnwanted()) {
          isStopped = true;
          end(); // who asks from now on would get only a part
        }
        return isStopped;
      },
      progress: (done, all) => {
        for (const { progress } of askers) {
          progress(done, all);
        }
      },
    });
    found.then(end, end);
    return { found, askers };
  }

  private async search(project: Project, control: WorkControl): Promise<FoundInProject> {
    for (let tries = 1; ; tries++) {
      const found = await searchProject(this.session.programs, project, control, { problems: false, uses: true });
      const hasOnlyChanged = [...found.failed.values()].every((reason) => reason === CHANGED);
      if (found.unused || control.stopped() || !hasOnlyChanged || tries === MOST_TRIES) {
        return found;
      }
    }
  }

  private listOf(unused: readonly UnusedInProject[]): UnusedAnswer {
    const { ownNumbers } = this.session.settings;
    const files = [...new Set(unused.map(({ file }) => file))];
    const numbers = new Map(files.map((file, index) => [file, index]));
    const things = unused.map((thing): ListedThing => {
      const { kind, object, id, name, state, kept, line, character, start, end } = thing;
      const file = numbers.get(thing.file) ?? 0;
      const isOurs = isOurThing(ownNumbers, thing);
      return { kind, object, id, name, state, kept, file, line, character, length: end - start, isOurs };
    });
    return { outcome: 'found', files: files.map(uriOf), things };
  }
}

/** Why nothing can be called unused. */
export function reasonFor(failed: ReadonlyMap<string, string>): string {
  const named = [...failed].slice(0, MOST_NAMED).map(([file, reason]) => `${file}: ${reason}`);
  const more = failed.size > MOST_NAMED ? ` and ${failed.size - MOST_NAMED} more` : '';
  return `Not every file could be read, and any of the others may use what seems unused. ${named.join('; ')}${more}`;
}
