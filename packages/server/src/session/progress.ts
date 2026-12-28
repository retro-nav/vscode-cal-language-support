import type { Connection, WorkDoneProgressServerReporter } from 'vscode-languageserver/node';
import type { Index } from '../workspace/index.ts';

/** Reading that is over sooner is not worth a message, in milliseconds. */
export const PATIENCE_MS = 500;
/** So often the numbers are brought up to date, in milliseconds. */
const INTERVAL = 200;
const TITLE = 'C/AL';

const percent = (part: number) => Math.floor(part * 100);
const countText = (done: number, all: number) => `${done.toLocaleString('en')} of ${all.toLocaleString('en')} files`;

/** Undefined when the editor refuses: work goes on without a message. */
const createReporter = (connection: Connection): Promise<WorkDoneProgressServerReporter | undefined> =>
  connection.window.createWorkDoneProgress().catch(() => undefined);

/** Shows in the editor that files are being read, and lets the user stop it (F-WSP-4). Call the result whenever something changed. */
export function showProgress(connection: Connection, index: Index, able: () => boolean): () => void {
  const progress = new ReadingProgress(connection, index);
  return () => {
    if (able()) {
      progress.startSoon();
    }
  };
}

class ReadingProgress {
  private readonly connection: Connection;
  private readonly index: Index;
  private reporter: WorkDoneProgressServerReporter | undefined;
  private timer: NodeJS.Timeout | undefined;
  private isAsking = false;
  private isRefused = false;
  /** The most files that waited at once: they count as all. */
  private mostWaiting = 0;

  constructor(connection: Connection, index: Index) {
    this.connection = connection;
    this.index = index;
  }

  startSoon() {
    const isUnderway = this.reporter || this.timer || this.isAsking;
    if (!isUnderway && !this.isRefused && this.index.busy) {
      this.updateAfter(PATIENCE_MS);
    }
  }
  private updateAfter(milliseconds: number) {
    this.timer = setTimeout(() => void this.update(), milliseconds);
  }
  private async update() {
    this.timer = undefined;
    if (!this.index.busy) {
      this.end();
      return;
    }
    this.reporter ??= await this.begin();
    if (this.reporter) {
      this.report(this.reporter);
      this.updateAfter(INTERVAL);
    }
  }
  private async begin(): Promise<WorkDoneProgressServerReporter | undefined> {
    this.isAsking = true;
    const reporter = await createReporter(this.connection);
    this.isAsking = false;
    if (!reporter) {
      this.isRefused = true;
      return undefined;
    }
    reporter.begin(TITLE, 0, 'Reading the workspace', true);
    reporter.token.onCancellationRequested(() => this.index.stop());
    return reporter;
  }
  private report(reporter: WorkDoneProgressServerReporter) {
    const { waiting } = this.index;
    this.mostWaiting = Math.max(this.mostWaiting, waiting);
    if (this.mostWaiting) {
      const done = this.mostWaiting - waiting;
      reporter.report(percent(1 - waiting / this.mostWaiting), countText(done, this.mostWaiting));
    }
  }
  private end() {
    this.reporter?.done();
    this.reporter = undefined;
    this.mostWaiting = 0;
  }
}

/** Progress of one piece of work that somebody waits for; shown only when it takes a while. The user can stop it (Q-PER-4). */
export function longWork(connection: Connection, title: string, able: boolean, patience: number) {
  let reporter: WorkDoneProgressServerReporter | undefined;
  let isOver = false;
  let isStopped = false;
  const begin = async () => {
    const created = await createReporter(connection);
    if (!created) {
      return;
    }
    created.begin(TITLE, 0, title, true);
    if (isOver) {
      created.done();
      return;
    }
    reporter = created;
    created.token.onCancellationRequested(() => {
      isStopped = true;
    });
  };
  const timer = able ? setTimeout(() => void begin(), patience) : undefined;
  return {
    report(done: number, all: number) {
      reporter?.report(percent(done / all), `${title}: ${countText(done, all)}`);
    },
    stopped: () => isStopped,
    done() {
      isOver = true;
      clearTimeout(timer);
      reporter?.done();
    },
  };
}
