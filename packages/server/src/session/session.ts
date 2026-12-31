import type { Connection } from 'vscode-languageserver/node';
import { Index } from '@cal/workspace';
import { tellExtension } from '../messages.ts';
import { UseCounts } from '../search/use-counts.ts';
import { DeletedObjects } from './deleted-objects.ts';
import { ProblemPublisher } from './problem-publisher.ts';
import { ProblemSearch } from './problem-search.ts';
import { showProgress } from './progress.ts';
import { ProjectCheck } from './project-check.ts';
import { Refresher } from './refresher.ts';
import { type WrittenSettings, readSettings } from './settings.ts';
import { UnusedSearch } from './unused-search.ts';
import { type ThreadPrograms, Workbench } from './workbench.ts';

/** All parts of the server for one editor, and what has to happen in several of them when something changes. */
export class Session extends Workbench {
  readonly refresher: Refresher;
  readonly problems: ProblemPublisher;
  readonly problemSearch: ProblemSearch;
  readonly deletedObjects: DeletedObjects;
  readonly unusedSearch: UnusedSearch;
  readonly projectCheck: ProjectCheck;
  readonly useCounts: UseCounts;
  /** The settings with which the workspace was read last. */
  private readAs = '';

  constructor(connection: Connection, programs: ThreadPrograms, patience: number) {
    super(connection, programs, patience);
    this.refresher = new Refresher(
      connection,
      () => this.support,
      () => (this.documents.size ? this.index.currentGeneration() : undefined),
    );
    this.problems = new ProblemPublisher(this, {
      deletedIn: (uri) => this.deletedObjects.marksIn(uri),
      checkedIn: (uri) => this.projectCheck.diagnosticsIn(uri),
    });
    this.deletedObjects = new DeletedObjects(this, this.problems);
    this.unusedSearch = new UnusedSearch(this);
    this.projectCheck = new ProjectCheck(this, this.unusedSearch, this.problems);
    this.useCounts = new UseCounts(this);
    this.problemSearch = new ProblemSearch(
      this,
      (document) => this.problems.publish(document),
      (error) => this.logFailure('The search for problems', error),
    );
  }

  // ---- the workspace

  /** The place of the cache comes with the first message, so the index that keeps one is made then. */
  useCache(folder: string | undefined) {
    let reportProgress = () => {};
    const index = new Index(
      this.programs.worker,
      () => {
        reportProgress();
        if (!index.busy) {
          this.refresher.schedule();
          this.problemSearch.schedule();
          this.deletedObjects.schedule();
          if (index.status.state === 'ready') {
            this.ruleFiles.filesRead(index.paths(), index.unread());
          }
        }
      },
      folder,
    );
    this.index = index;
    reportProgress = showProgress(this.connection, index, () => this.support.progress);
  }

  readWorkspace({ again = false } = {}) {
    this.readAs = this.readingKey;
    void this.index.start(this.localFolders(), {
      encoding: this.settings.encoding,
      choice: this.ruleFiles.choice,
      anew: again,
    });
  }

  private get readingKey(): string {
    return `${this.settings.encoding} ${this.ruleFiles.choiceKey}`;
  }

  // ---- the settings of the editor and the files of the project, together (F-RUL-2)

  /** Before the workspace is read, which depends on the code page. */
  readFirstSettings() {
    this.ruleFiles.read();
    this.baselineFile.read();
    this.takeSettings();
  }

  changeSettings(written: WrittenSettings = {}) {
    this.written = written;
    this.applySettings();
    this.projectCheck.showAgain();
  }

  /** The rule file or the baseline may be another one. */
  projectFilesChanged() {
    const haveRulesChanged = this.ruleFiles.read();
    // Which baseline counts depends on the rule file.
    const hasBaselineChanged = this.baselineFile.read();
    if (haveRulesChanged || hasBaselineChanged) {
      this.applySettings();
    }
    if (haveRulesChanged) {
      this.projectCheck.forget();
    } else if (hasBaselineChanged) {
      this.projectCheck.compareAgain();
    }
  }

  private takeSettings() {
    const { facts, rules } = this.ruleFiles;
    this.settings = readSettings(this.written, facts, rules);
    // The editor itself opens the files, in the code page that the project names.
    tellExtension(this.connection, 'cal/encoding', { encoding: facts?.encoding ?? null });
  }

  private applySettings() {
    this.takeSettings();
    for (const document of this.documents.values()) {
      this.problems.publish(document);
    }
    this.problemSearch.settingsChanged();
    this.deletedObjects.publishClosedFiles();
    this.refresher.refresh();
    if (this.readingKey !== this.readAs) {
      this.readWorkspace();
    }
  }

  stop() {
    this.refresher.stop();
    this.problemSearch.stop();
    this.useCounts.stop();
    this.deletedObjects.stop();
    this.projectCheck.stop();
    this.index.stop();
  }
}
