import type { Connection, WorkDoneProgressServerReporter } from 'vscode-languageserver/node';
import type { Index } from './index.ts';

/** Reading that is over sooner is not worth a message. */
const PATIENCE = 500, PAUSE = 200;

/** Shows in the editor that files are being read, and lets the user stop it (F-WSP-4). Call the result whenever something changed. */
export function showProgress(connection: Connection, index: Index, able: () => boolean): () => void {
  let shown: WorkDoneProgressServerReporter | undefined, timer: NodeJS.Timeout | undefined, most = 0, asking = false, refused = false;
  const tick = async () => {
    timer = undefined;
    if (!index.busy) { shown?.done(); shown = undefined; most = 0; return; }
    if (!shown) {
      asking = true;
      const made = await connection.window.createWorkDoneProgress().catch(() => undefined);
      asking = false;
      if (!made) { refused = true; return; }
      shown = made;
      shown.begin('C/AL', 0, 'Reading the workspace', true);
      shown.token.onCancellationRequested(() => index.stop());
    }
    const { waiting } = index;
    most = Math.max(most, waiting);
    if (most) shown.report(Math.floor((1 - waiting / most) * 100), `${(most - waiting).toLocaleString('en')} of ${most.toLocaleString('en')} files`);
    timer = setTimeout(tick, PAUSE);
  };
  return () => { if (able() && !refused && !asking && !timer && !shown && index.busy) timer = setTimeout(tick, PATIENCE); };
}
