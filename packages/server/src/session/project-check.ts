import { type Severity, isReportedCode, isRuleCode, severityInReport } from '@cal/core';
import { type Finding, SLICE_MS, checkFiles, fileOf, foldersAround } from '@cal/workspace';
import type { Diagnostic } from 'vscode-languageserver/node';
import { uriOf } from '../search/location.ts';
import { candidateFor, limited } from './diagnostics.ts';
import type { FoundProblem, OpenDocument } from './open-document.ts';
import { longWork } from './progress.ts';
import type { Session } from './session.ts';

/** How long to wait at a time while files are read. */
const READING_MS = 1000;

export type BaselineChange = 'accept' | 'update';
export interface CheckSummary {
  files: number;
  /** What the baseline does not accept. */
  isNew: Record<Severity, number>;
  /** Of those, how many `cal.problems.off` hides here. The build server reports them all the same. */
  hidden: number;
  accepted: number;
  /** Accepted, and not found any more. */
  unneeded: number;
  /** Files that could not be checked. */
  failed: number;
  /** Something changed while it ran, so this may not be true any more. */
  isOutdated: boolean;
  hasRules: boolean;
}
export type CheckAnswer =
  { outcome: 'checked'; summary: CheckSummary } | { outcome: 'stopped' } | { outcome: 'notAble'; reason: string };
export type ChangeAnswer =
  { outcome: 'changed'; before: number; after: number } | { outcome: 'notAble'; reason: string };

const notAble = (reason: string) => ({ outcome: 'notAble', reason }) as const;
type Findings = Map<string, Finding[]>;

/**
 * The check of the whole project, which somebody asks for, with what `cal-check` finds (F-RUL-8). What is new stays among the problems of files
 * that are not open, until they change. An open document shows its own problems, as they are now.
 */
export class ProjectCheck {
  private readonly session: Session;
  /** Grows with each check and when nobody wants the result any more; an older one that still runs sees it and ends. */
  private run = 0;
  /** So many changes were made in open documents and in files. */
  private changes = 0;
  /** The state of all texts that `found` is about; undefined before the first check. */
  private checked: string | undefined;
  private found: Findings = new Map();
  private isNew: Findings = new Map();
  private failed: ReadonlyMap<string, string> = new Map();
  private unneeded = 0;

  constructor(session: Session) {
    this.session = session;
  }

  /** Unsaved text counts, as everywhere in the editor. */
  async check(): Promise<CheckAnswer> {
    const run = ++this.run;
    const { index, connection, programs, support, patience } = this.session;
    while (index.busy && run === this.run) {
      await index.ready(READING_MS);
    }
    if (run !== this.run) {
      return { outcome: 'stopped' };
    }
    const obstacle = this.obstacle();
    if (obstacle) {
      return notAble(obstacle);
    }
    const texts = this.currentTexts();
    const { testCode, rules } = this.session.settings;
    const progress = longWork(connection, 'Checking the project', support.progress, patience);
    const stopped = () => run !== this.run || progress.stopped();
    try {
      const { files, failed } = await checkFiles(
        index,
        programs.checker,
        { open: this.openTexts(), settings: { testCode, rules } },
        { stopped, progress: progress.report },
      );
      if (stopped()) {
        return { outcome: 'stopped' };
      }
      this.checked = texts;
      this.failed = failed;
      this.found = new Map(files.map(({ file, findings }) => [file, findings]));
    } finally {
      progress.done();
    }
    for (const [file, reason] of this.failed) {
      connection.console.warn(`Not checked: ${file}: ${reason}`);
    }
    this.compareAgain();
    return { outcome: 'checked', summary: this.summary() };
  }

  /** What the baseline has to become so that it fits the last check; nothing is written here. */
  baselineAfter(change: BaselineChange) {
    const reason = this.obstacle() ?? this.gap();
    if (reason) {
      return notAble(reason);
    }
    const { accepted } = this.session.baselineFile;
    const keys = [...this.found.values()].flat().map(({ key }) => key);
    return { baseline: change === 'accept' ? accepted.extended(keys) : accepted.updated(keys) };
  }

  /** The baseline is another one. */
  compareAgain() {
    const { accepted } = this.session.baselineFile;
    const all = [...this.found].flatMap(([file, findings]) => findings.map((finding) => ({ file, finding })));
    const { isNew, unneeded } = accepted.compare(all.map(({ finding }) => finding.key));
    const before = this.isNew;
    const fresh = Map.groupBy(
      all.filter((_, i) => isNew[i]),
      ({ file }) => file,
    );
    this.isNew = new Map([...fresh].map(([file, items]) => [file, items.map(({ finding }) => finding)]));
    this.unneeded = unneeded;
    this.publish(new Set([...before.keys(), ...this.isNew.keys()]));
  }

  /** The rules or the files of the project are others, so nothing that was found is certain any more. */
  forget() {
    this.stop();
    this.checked = undefined;
    const files = [...this.isNew.keys()];
    this.found = new Map();
    this.isNew = new Map();
    this.publish(files);
  }

  stop() {
    this.run++;
  }

  documentChanged(uri: string) {
    this.changes++;
    this.forgetFile(fileOf(uri));
  }

  /** Files, or folders that hold some. */
  filesChanged(uris: string[]) {
    if (this.checked === undefined) {
      return;
    }
    const changed = new Set(uris.map(fileOf));
    const hasChanged = (file: string) => [file, ...foldersAround(file)].some((path) => changed.has(path));
    const { index } = this.session;
    if ([...changed].some((file) => index.includes(file)) || index.paths().some(hasChanged)) {
      this.changes++; // the index reads them later
    }
    const gone = [...this.found.keys()].filter(hasChanged);
    for (const file of gone) {
      this.forgetFile(file);
    }
    this.publish(gone);
  }

  diagnosticsIn(uri: string): Diagnostic[] {
    const findings = (this.isNew.get(fileOf(uri)) ?? []).filter(({ code }) => !this.isHidden(code));
    return limited(findings.map((finding) => candidateFor(finding, () => rangeOf(finding))));
  }

  /** What a document shows that was opened just now, until it has been searched itself: or a problem would vanish when somebody clicks on it. */
  problemsIn(document: OpenDocument): FoundProblem[] {
    return (this.found.get(fileOf(document.uri)) ?? []).flatMap((finding) => {
      const { code, details, severity, key } = finding;
      const { start, end } = rangeOf(finding);
      return isReportedCode(code)
        ? [{ code, details, severity, key, start: document.offset(start), end: document.offset(end) }]
        : []; // errors of syntax are found at once
    });
  }

  private forgetFile(file: string) {
    this.found.delete(file);
    this.isNew.delete(file);
  }

  private isHidden = (code: string) => !isRuleCode(code) && this.session.settings.problemsOff.has(code);

  /** Why the project cannot be checked: where `cal-check` ends with 2. */
  private obstacle(): string | undefined {
    const { index, ruleFiles, baselineFile } = this.session;
    if (index.status.state === 'stopped') {
      return 'The reading of the workspace was stopped. Read it again first.';
    }
    const mistake = ruleFiles.obstacle ?? baselineFile.obstacle;
    if (mistake) {
      return mistake;
    }
    return index.paths().length ? undefined : 'There is no C/AL file in this workspace.';
  }

  /** Why the last check says too little to write a baseline by it. */
  private gap(): string | undefined {
    if (this.checked === undefined || this.checked !== this.currentTexts()) {
      return 'Something has changed since the last check. Check the project again first.';
    }
    return this.failed.size ? 'Not every file could be checked, so nobody knows what is in the others.' : undefined;
  }

  private currentTexts = () => `${this.session.index.fileGeneration} ${this.changes}`;

  /** `cal-check` sees no file that does not belong to the project. */
  private openTexts(): Map<string, string> {
    const { documents, index } = this.session;
    const open = [...documents.values()].filter(({ uri }) => uri.startsWith('file:') && index.includes(fileOf(uri)));
    return new Map(open.map(({ uri, doc }) => [fileOf(uri), doc.text]));
  }

  private summary(): CheckSummary {
    const fresh = [...this.isNew.values()].flat();
    const count = (severity: Severity) => fresh.filter((finding) => severityInReport(finding) === severity).length;
    return {
      files: this.session.index.paths().length,
      isNew: { error: count('error'), warning: count('warning'), hint: count('hint') },
      hidden: fresh.filter(({ code }) => this.isHidden(code)).length,
      accepted: [...this.found.values()].reduce((sum, { length }) => sum + length, -fresh.length),
      unneeded: this.unneeded,
      failed: this.failed.size,
      isOutdated: this.checked !== this.currentTexts(),
      hasRules: this.session.settings.rules !== undefined,
    };
  }

  /** In slices, so that a key is answered between them (Q-PER-1). */
  private publish(files: Iterable<string>) {
    const left = [...files];
    const next = () => {
      const start = performance.now();
      for (let file = left.pop(); file !== undefined; file = left.pop()) {
        this.session.publishClosedFile(uriOf(file));
        if (performance.now() - start > SLICE_MS) {
          setImmediate(next);
          return;
        }
      }
    };
    next();
  }
}

const rangeOf = ({ line, character, endLine, endCharacter }: Finding) => ({
  start: { line, character },
  end: { line: endLine, character: endCharacter },
});
