import { SLICE_MS } from './time-slice.ts';
import { createHash } from 'node:crypto';
import {
  type FindingKey,
  type Severity,
  isAboutProject,
  isReportedCode,
  keyText,
  severityInReport,
  wantsUnused,
} from '@cal/core';
import {
  type BaselineChange,
  type Finding,
  type FoundInProject,
  type Project,
  changedBaseline,
  fileOf,
  foldersAround,
  isAsRead,
  isFolder,
  isInside,
  readProject,
  searchProject,
  writeBaseline,
  uriOf,
} from '@cal/workspace';
import type { Diagnostic } from 'vscode-languageserver/node';
import type { ChangeAnswer, CheckAnswer, CheckSummary, NotAble, Stopped } from '../protocol.ts';
import { candidateFor, limited } from './diagnostics.ts';
import { notAble, notAbleBy } from './not-able.ts';
import type { FoundProblem, OpenDocument } from './open-document.ts';
import { unusedInDocument } from './unused-in-document.ts';
import type { Workbench } from './workbench.ts';
import type { ProblemPublisher } from './problem-publisher.ts';
import { isHiddenProblem } from './settings.ts';
import { type FoundUnused, UnusedAfterCheck } from './unused-after-check.ts';
import type { UnusedSearch } from './unused-search.ts';
import { CheckedFindings, changedFiles } from './checked-findings.ts';

interface Judged {
  project: Project;
  found: FoundInProject;
}
/** What somebody was told, to know it again. */
interface Told {
  check: number;
  project: Project;
  /** Another one when anything else was found, or the baseline is another one. */
  signature: string;
  /** The same for what nothing uses, as soon as that is known. */
  unused?: string;
}

const STOPPED: Stopped = { outcome: 'stopped' };

/**
 * The check of the whole project, which somebody asks for. It reads the saved files as `cal-check` does and nothing that the editor knows, or
 * a baseline could accept what no build finds (F-RUL-8, Q-COR-5). What is new stays among the problems of files that are not open. An open
 * document shows its own problems, as they are now.
 */
export class ProjectCheck {
  private readonly workbench: Workbench;
  private readonly unusedSearch: UnusedSearch;
  private readonly problems: ProblemPublisher;
  private readonly unusedLater: UnusedAfterCheck;
  private readonly findings = new CheckedFindings();
  /** Grows with each check and when nobody wants the result any more; an older one that still runs sees it and ends. */
  private run = 0;
  /** The last check that somebody was told about. */
  private told: Told | undefined;
  private hasBaselineChanged = false;
  /** Files and folders that changed while a check runs. */
  private readonly changed = new Set<string>();

  constructor(workbench: Workbench, unusedSearch: UnusedSearch, problems: ProblemPublisher) {
    this.workbench = workbench;
    this.unusedSearch = unusedSearch;
    this.problems = problems;
    this.unusedLater = new UnusedAfterCheck(workbench, unusedSearch);
  }

  check(): Promise<CheckAnswer> {
    return this.keepingSearch(() => this.checkAll());
  }

  /** Checks once more, because nobody announces every change of a file, and writes only if all is as somebody has seen it. */
  changeBaseline(change: BaselineChange, check: number): Promise<ChangeAnswer> {
    return this.keepingSearch(() => this.checkAndChange(change, check));
  }

  private async checkAll(): Promise<CheckAnswer> {
    const judged = await this.judge();
    if ('outcome' in judged) {
      return judged;
    }
    const { project, found } = judged;
    const { console } = this.workbench.connection;
    const isSearchingUnused = wantsUnused(project.settings) && !found.failed.size;
    const told: Told = { check: this.run, project, signature: signatureOf(project, keysOf(found)) };
    this.told = told;
    for (const [file, reason] of found.failed) {
      console.warn(`Not checked: ${file}: ${reason}`);
    }
    this.take(judged);
    if (isSearchingUnused) {
      this.unusedLater.start({ check: told.check, project, take: (unused) => this.takeUnused(told, unused) });
    }
    return { outcome: 'checked', summary: { ...this.summary(judged), isSearchingUnused } };
  }

  private async checkAndChange(change: BaselineChange, check: number): Promise<ChangeAnswer> {
    if (this.told?.check !== check) {
      return notAble('This check is not the last one, or the rules have changed since. Check the project again first.');
    }
    const { signature, unused } = this.told;
    const judged = await this.judge({ uses: true });
    if ('outcome' in judged) {
      return judged;
    }
    const { project, found } = judged;
    if (found.failed.size) {
      return notAble('Not every file could be checked, so nobody knows what is in the others.');
    }
    const keys = keysOf(found);
    const ofUnused = keys.filter(({ code }) => isAboutProject(code));
    const isSame =
      signatureOf(
        project,
        keys.filter(({ code }) => !isAboutProject(code)),
      ) === signature &&
      (unused === undefined || signatureOf(project, ofUnused) === unused);
    if (!isSame || this.isOutdated(judged)) {
      return notAble('Something has changed since the check. Check the project again first.');
    }
    const before = project.baseline.size;
    const fresh = project.baseline.compare(ofUnused).isNew.filter(Boolean).length;
    const unseen = unused === undefined && change === 'accept' ? fresh : 0;
    const changed = changedBaseline(project, change, keys);
    this.take(judged);
    if (!changed) {
      return { outcome: 'changed', before, after: before, unseen };
    }
    try {
      writeBaseline(project, changed);
    } catch (error) {
      return notAbleBy(error);
    }
    return { outcome: 'changed', before, after: changed.size, unseen };
  }

  /** The baseline is another one. */
  compareAgain() {
    this.hasBaselineChanged = true;
    this.compare();
  }

  /** What the editor hides may be something else. */
  showAgain() {
    this.publish(this.findings.filesWithNew);
  }

  /** The rules or the files of the project are others, so nothing that was found is certain any more. */
  forget() {
    this.stop();
    this.unusedSearch.forget();
    this.told = undefined;
    const files = this.findings.filesWithNew;
    this.findings.clear();
    this.publish(files);
    this.publish(this.openFiles());
  }

  stop() {
    this.run++;
    this.unusedLater.forget();
  }

  /** Files, or folders that hold some. What was found in them is not certain any more. */
  filesChanged(uris: string[]) {
    const paths = uris.map(fileOf);
    for (const path of paths) {
      this.changed.add(path);
    }
    this.publish(this.findings.markOld(new Set(paths)));
  }

  diagnosticsIn(uri: string): Diagnostic[] {
    const findings = this.findings.newIn(fileOf(uri)).filter(({ code }) => !this.isHidden(code));
    return limited(findings.map((finding) => candidateFor(finding, () => rangeOf(finding))));
  }

  /** What a document shows that was opened just now, until it has been searched itself: or a problem would vanish when somebody clicks on it. */
  problemsIn(document: OpenDocument): FoundProblem[] {
    return this.findings.allIn(fileOf(document.uri)).flatMap((finding) => {
      const { code, details, severity, key } = finding;
      const { start, end } = rangeOf(finding);
      return isReportedCode(code) && !isAboutProject(code)
        ? [{ code, details, severity, key, start: document.offset(start), end: document.offset(end) }]
        : []; // errors of syntax are found at once
    });
  }

  /** What nothing in the project uses. No document can say it about itself, so it stays while the document is open, until that is saved. */
  unusedIn(document: OpenDocument): FoundProblem[] {
    return unusedInDocument(document, this.findings.allIn(fileOf(document.uri)));
  }

  private take({ project, found }: Judged) {
    this.unusedLater.forget(); // that was for the check before
    this.findings.take(found, found.unused === undefined && wantsUnused(project.settings));
    this.findings.markOld(this.changed);
    this.compare();
  }

  private takeUnused(told: Told, { unused, keys, stamps }: FoundUnused) {
    this.findings.addUnused(unused, stamps);
    this.findings.markOld(this.changed, stamps);
    told.unused = signatureOf(told.project, keys);
    this.compare();
  }

  /** Every check ends the search for unused code. Whoever still waits for that gets it all the same when nothing came of the check. */
  private async keepingSearch<Answer>(check: () => Promise<Answer>): Promise<Answer> {
    const { run: before, told } = this;
    const answer = check();
    const { run } = this;
    try {
      return await answer;
    } finally {
      const hasEndedIt = run !== before && run === this.run && told === this.told;
      if (hasEndedIt) {
        this.unusedLater.resume();
      }
    }
  }

  private async judge({ uses } = { uses: false }): Promise<Judged | Stopped | NotAble> {
    const run = ++this.run;
    this.unusedLater.pause();
    this.changed.clear();
    this.hasBaselineChanged = false;
    const { programs, projectFolder } = this.workbench;
    if (projectFolder === undefined) {
      return notAble('Open the folder of the project first.');
    }
    const progress = this.workbench.longWork('Checking the project');
    const stopped = () => run !== this.run || progress.stopped();
    try {
      const project = readProject(projectFolder);
      const wanted = { problems: true, uses: uses && wantsUnused(project.settings) };
      const found = await searchProject(programs, project, { stopped, progress: progress.report }, wanted);
      return stopped() ? STOPPED : { project, found };
    } catch (error) {
      return notAbleBy(error);
    } finally {
      progress.done();
    }
  }

  private compare() {
    const before = this.findings.filesWithNew;
    this.findings.compare(this.workbench.baselineFile.accepted);
    // An open document also has what was accepted, so it may need another look.
    this.publish(new Set([...before, ...this.findings.filesWithNew, ...this.openFiles()]));
  }

  private openFiles = () => [...this.workbench.documents.keys()].map(fileOf);

  /** Something that the check has read is not the same any more, or something is new. */
  private isOutdated({ project, found }: Pick<Judged, 'project' | 'found'>): boolean {
    if (!this.changed.size) {
      return this.hasBaselineChanged;
    }
    const { index } = this.workbench;
    const known = new Set([...found.stamps.keys()].flatMap((file) => [file, ...foldersAround(file)]));
    const isNew = (path: string) =>
      isInside(path, project.folder) &&
      !known.has(path) &&
      (index.includes(path) ? !isAsRead(found, path) : index.mayHold(path) && isFolder(path));
    return this.hasBaselineChanged || changedFiles(found, this.changed).length > 0 || [...this.changed].some(isNew);
  }

  private isHidden = (code: string) => isHiddenProblem(code, this.workbench.settings);

  private summary(judged: Judged): Omit<CheckSummary, 'isSearchingUnused'> {
    const { project, found } = judged;
    const { allNew: fresh, acceptedCount: accepted, unneededCount: unneeded } = this.findings;
    const count = (severity: Severity) => fresh.filter((finding) => severityInReport(finding) === severity).length;
    return {
      check: this.run,
      ...(this.workbench.localFolders().length > 1 && { folder: project.folder }),
      files: found.fileCount,
      isNew: { error: count('error'), warning: count('warning'), hint: count('hint') },
      hidden: fresh.filter(({ code }) => this.isHidden(code)).length,
      accepted,
      unneeded,
      failed: found.failed.size,
      isOutdated: this.isOutdated(judged),
      hasRules: project.settings.rules !== undefined,
    };
  }

  /** An open document takes only what it cannot find itself. */
  private publishFile(uri: string) {
    const document = this.workbench.documentOf(uri);
    if (!document) {
      this.problems.publishClosed(uri);
      return;
    }
    const unused = this.unusedIn(document);
    if (unused.length || document.unused.length) {
      document.unused = unused;
      this.problems.publish(document);
    }
  }

  /** In slices, so that a key is answered between them (Q-PER-1). */
  private publish(files: Iterable<string>) {
    const left = [...files];
    const next = () => {
      const start = performance.now();
      for (let file = left.pop(); file !== undefined; file = left.pop()) {
        this.publishFile(uriOf(file));
        if (performance.now() - start > SLICE_MS) {
          setImmediate(next);
          return;
        }
      }
    };
    next();
  }
}

const keysOf = ({ files }: Pick<FoundInProject, 'files'>): FindingKey[] =>
  files.flatMap(({ findings }) => findings.map(({ key }) => key));

function signatureOf({ folder, baseline }: Project, keys: readonly FindingKey[]): string {
  const hash = createHash('sha256').update(folder).update(baseline.toText());
  for (const key of keys) {
    hash.update(keyText(key));
  }
  return hash.digest('hex');
}

const rangeOf = ({ line, character, endLine, endCharacter }: Finding) => ({
  start: { line, character },
  end: { line: endLine, character: endCharacter },
});
