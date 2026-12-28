import type { Connection } from 'vscode-languageserver/node';
import type { ClientSupport } from './settings.ts';

const SETTLE_MS = 300;

/** Asks the editor to fetch colours, hints and lenses again, because names may mean something else now. */
export class Refresher {
  private readonly connection: Connection;
  private readonly support: () => ClientSupport;
  /** The state of what all files declare; undefined when nothing is shown. */
  private readonly generation: () => number | undefined;
  private shownGeneration = -1;
  private timer: NodeJS.Timeout | undefined;

  constructor(connection: Connection, support: () => ClientSupport, generation: () => number | undefined) {
    this.connection = connection;
    this.support = support;
    this.generation = generation;
  }

  refresh() {
    const { refreshColours, refreshHints, refreshLenses } = this.support();
    if (refreshColours) {
      this.connection.languages.semanticTokens.refresh();
    }
    if (refreshHints) {
      void this.connection.languages.inlayHint.refresh();
    }
    if (refreshLenses) {
      void this.connection.sendRequest('workspace/codeLens/refresh');
    }
  }

  /** Waits until changes settle, and refreshes only if the declarations really are others. */
  schedule() {
    const { refreshColours, refreshHints, refreshLenses } = this.support();
    if (this.timer || !(refreshColours || refreshHints || refreshLenses)) {
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = undefined;
      const generation = this.generation();
      if (generation === undefined || generation === this.shownGeneration) {
        return;
      }
      this.shownGeneration = generation;
      this.refresh();
    }, SETTLE_MS);
  }

  stop() {
    clearTimeout(this.timer);
  }
}
