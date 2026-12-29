import type { Session } from '../session/session.ts';
import { fileOf } from '../workspace/index.ts';
import { type CountsByFile, findUsesInFiles } from './uses.ts';

/** The editor asks for each visible lens by itself; those that come within this time are counted together, in milliseconds. */
const COLLECT_MS = 100;

export interface UseCount {
  uses: number;
  files: number;
}
interface Wanted {
  identity: string;
  words: string[];
}
type Answer = (count: UseCount | undefined) => void;

/**
 * How often things are used in the workspace, for lenses (F-LNS-1). Everything that is asked for together is counted in one search, and one
 * search runs at a time. A number stays until a file changes on the disk: counting again after every key would keep the computer busy.
 */
export class UseCounts {
  private readonly session: Session;
  private known = new Map<string, UseCount>();
  private knownFor = -1;
  private readonly waiting = new Map<string, { words: string[]; answers: Answer[] }>();
  private timer: NodeJS.Timeout | undefined;
  private isSearching = false;
  private isStopped = false;

  constructor(session: Session) {
    this.session = session;
  }

  /** Undefined when nobody can say: the workspace is not read, a file could not be, or the search was stopped. */
  count({ identity, words }: Wanted): Promise<UseCount | undefined> {
    this.forgetOld();
    const known = this.known.get(identity);
    if (known || this.isStopped) {
      return Promise.resolve(known);
    }
    return new Promise((answer) => {
      const waiting = this.waiting.get(identity) ?? { words, answers: [] };
      waiting.answers.push(answer);
      this.waiting.set(identity, waiting);
      this.schedule();
    });
  }

  stop() {
    this.isStopped = true;
    clearTimeout(this.timer);
    this.answer(this.takeWaiting(), undefined);
  }

  private forgetOld() {
    const { fileGeneration } = this.session.index;
    if (fileGeneration !== this.knownFor) {
      this.known = new Map();
      this.knownFor = fileGeneration;
    }
  }

  private schedule() {
    if (!this.isSearching) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => void this.search(), COLLECT_MS);
    }
  }

  private takeWaiting() {
    const taken = new Map(this.waiting);
    this.waiting.clear();
    return taken;
  }

  private answer(asked: ReturnType<UseCounts['takeWaiting']>, counts: CountsByFile | undefined) {
    for (const [identity, { answers }] of asked) {
      const files = [...(counts?.get(identity)?.values() ?? [])];
      const count = counts && { uses: files.reduce((sum, uses) => sum + uses, 0), files: files.length };
      if (count) {
        this.known.set(identity, count);
      }
      for (const answer of answers) {
        answer(count);
      }
    }
  }

  private async search() {
    this.isSearching = true;
    const asked = this.takeWaiting();
    let counts: CountsByFile | undefined;
    try {
      counts = await this.countAll(asked);
    } catch (error) {
      this.session.connection.console.error(`Counting uses failed: ${error}`);
    }
    this.answer(asked, counts);
    this.isSearching = false;
    if (this.waiting.size && !this.isStopped) {
      this.schedule();
    }
  }

  private async countAll(asked: ReturnType<UseCounts['takeWaiting']>): Promise<CountsByFile | undefined> {
    const { index, documents, programs } = this.session;
    if (!(await index.ready()) || index.status.failed) {
      return undefined;
    }
    const { fileGeneration } = index;
    const open = [...documents.values()].filter(({ uri }) => uri.startsWith('file:'));
    const isOld = () => this.isStopped || index.fileGeneration !== fileGeneration;
    const { counts, failed } = await findUsesInFiles(
      index,
      programs.seeker,
      {
        identity: [...asked.keys()],
        counts: true,
        words: [...new Set([...asked.values()].flatMap(({ words }) => words))],
        open: new Map(open.map(({ uri, doc }) => [fileOf(uri), doc.text])),
      },
      { stopped: isOld, progress: () => {} },
    );
    return failed || isOld() ? undefined : counts;
  }
}
