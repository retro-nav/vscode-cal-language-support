import type { Connection, WorkDoneProgressServerReporter } from 'vscode-languageserver/node';
import type { Index } from './index.ts';

/** Reading that is over sooner is not worth a message. */
export const PATIENCE = 500;
const PAUSE = 200;

/** Shows in the editor that files are being read, and lets the user stop it (F-WSP-4). Call the result whenever something changed. */
export function showProgress(connection: Connection, index: Index, able: () => boolean): () => void {
  let shown: WorkDoneProgressServerReporter | undefined;
  let timer: NodeJS.Timeout | undefined;
  let most = 0;
  let asking = false;
  let refused = false;
  const tick = async () => {
    timer = undefined;
    if (!index.busy) {
      shown?.done();
      shown = undefined;
      most = 0;
      return;
    }
    if (!shown) {
      asking = true;
      const made = await connection.window.createWorkDoneProgress().catch(() => undefined);
      asking = false;
      if (!made) {
        refused = true;
        return;
      }
      shown = made;
      shown.begin('C/AL', 0, 'Reading the workspace', true);
      shown.token.onCancellationRequested(() => index.stop());
    }
    const { waiting } = index;
    most = Math.max(most, waiting);
    if (most) {
      shown.report(
        Math.floor((1 - waiting / most) * 100),
        `${(most - waiting).toLocaleString('en')} of ${most.toLocaleString('en')} files`,
      );
    }
    timer = setTimeout(tick, PAUSE);
  };
  return () => {
    if (able() && !refused && !asking && !timer && !shown && index.busy) {
      timer = setTimeout(tick, PATIENCE);
    }
  };
}

/** Progress of one piece of work that somebody waits for; shown only when it takes a while. The user can stop it (Q-PER-4). */
export function longWork(connection: Connection, title: string, able: boolean, patience: number) {
  let shown: WorkDoneProgressServerReporter | undefined;
  let over = false;
  let stopped = false;
  const timer =
    able &&
    setTimeout(async () => {
      const made = await connection.window.createWorkDoneProgress().catch(() => undefined);
      if (!made) {
        return;
      }
      made.begin('C/AL', 0, title, true);
      if (over) {
        made.done();
        return;
      }
      shown = made;
      made.token.onCancellationRequested(() => {
        stopped = true;
      });
    }, patience);
  return {
    report(done: number, all: number) {
      shown?.report(
        Math.floor((done / all) * 100),
        `${title}: ${done.toLocaleString('en')} of ${all.toLocaleString('en')} files`,
      );
    },
    stopped: () => stopped,
    done() {
      over = true;
      if (timer) {
        clearTimeout(timer);
      }
      shown?.done();
    },
  };
}
