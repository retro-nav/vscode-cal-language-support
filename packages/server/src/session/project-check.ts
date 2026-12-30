import { createHash } from 'node:crypto';
import {
  type FindingKey,
  type Severity,
  isAboutProject,
  isReportedCode,
  isRuleCode,
  severityInReport,
  wantsUnused,
} from '@cal/core';
import {
  type BaselineChange,
  type Finding,
  type FoundInProject,
  NotAbleToCheck,
  type Project,
  SLICE_MS,
  changedBaseline,
  fileOf,
  foldersAround,
  isAsRead,
  isFolder,
  isInside,
  readProject,
  searchProject,
  withUnused,
  writeBaseline,
} from '@cal/workspace';
import type { Diagnostic } from 'vscode-languageserver/node';
import { uriOf } from '../search/location.ts';
import { candidateFor, limited } from './diagnostics.ts';
import type { FoundProblem, OpenDocument } from './open-document.ts';
import { unusedInDocument } from './unused-in-document.ts';
import { reasonFor } from './unused-search.ts';
import { longWork } from './progress.ts';
import type { Session } from './session.ts';

export interface CheckSummary {
  /** Of this check: who wants to change the baseline by it, says it again. */
  check: number;
  /** Said where a workspace has several, because only one of them is checked. */
  folder?: string;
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
  /** Files changed while it ran, so this may not be true any more. */
  isOutdated: boolean;
  hasRules: boolean;
  /** What nothing uses is still searched for, and comes later (specs/006). */
  isSearchingUnused: boolean;
}
interface NotAble {
  outcome: 'notAble';
  reason: string;
}
interface Stopped {
  outcome: 'stopped';
}
interface ChangedBaseline {
  outcome: 'changed';
  before: number;
  after: number;
  /** So much code that nothing uses was found only now, and nobody has seen it before. */
  unseen: number;
}
/** What the search for unused code has found after a check, for whoever was told about that. */
export type UnusedNews =
  { outcome: 'found'; check: number; isNew: number; unneeded: number } | { outcome: 'notAble'; reason: string };
export type CheckAnswer = { outcome: 'checked'; summary: CheckSummary } | Stopped | NotAble;
export type ChangeAnswer = ChangedBaseline | Stopped | NotAble;

interface Judged {
  project: Project;
  found: FoundInProject;
}
/** What somebody was told, to know it again. */
interface Told {
  check: number;
  project: Project;
  isSearchingUnused: boolean;
  /** Another one when anything else was found, or the baseline is another one. */
  signature: string;
  /** The same for what nothing uses, as soon as that is known. */
  unused?: string;
}

const STOPPED: Stopped = { outcome: 'stopped' };
const notAble = (reason: string): NotAble => ({ outcome: 'notAble', reason });

function notAbleBy(error: unknown): NotAble {
  if (error instanceof NotAbleToCheck) {
    return notAble(error.message);
  }
  throw error;
}

type Findings = Map<string, readonly Finding[]>;

/**
 * The check of the whole project, which somebody asks for. It reads the saved files as `cal-check` does and nothing that the editor knows, or
 * a baseline could accept what no build finds (F-RUL-8, Q-COR-5). What is new stays among the problems of files that are not open. An open
 * document shows its own problems, as they are now.
 */
export class ProjectCheck {
  private readonly session: Session;
  /** Grows with each check and when nobody wants the result any more; an older one that still runs sees it and ends. */
  private run = 0;
  /** The last check that somebody was told about. */
  private told: Told | undefined;
  private found: Findings = new Map();
  private isNew: Findings = new Map();
  private unneeded = 0;
  /** What nothing uses is not among what was found, although a rule asks for it. */
  private isUnusedMissing = false;
  private stamps: FoundInProject['stamps'] = new Map();
  /** Files that changed since they were checked. What was found there is not shown, but still counts for what is new elsewhere. */
  private readonly old = new Set<string>();
  private hasBaselineChanged = false;
  /** Files and folders that changed while a check runs. */
  private readonly changed = new Set<string>();

  constructor(session: Session) {
    this.session = session;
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
    const { console } = this.session.connection;
    const isSearchingUnused = wantsUnused(project.settings) && !found.failed.size;
    this.told = { check: this.run, project, isSearchingUnused, signature: signatureOf(project, keysOf(found)) };
    for (const [file, reason] of found.failed) {
      console.warn(`Not checked: ${file}: ${reason}`);
    }
    this.take(judged);
    if (isSearchingUnused) {
      this.addUnusedLater(this.told);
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
    this.publish(this.isNew.keys());
  }

  /** The rules or the files of the project are others, so nothing that was found is certain any more. */
  forget() {
    this.stop();
    this.session.unusedSearch.forget();
    this.told = undefined;
    const files = [...this.isNew.keys()];
    this.found = new Map();
    this.isNew = new Map();
    this.publish(files);
    this.publish(this.openFiles());
  }

  stop() {
    this.run++;
  }

  /** Files, or folders that hold some. What was found in them is not certain any more. */
  filesChanged(uris: string[]) {
    const paths = uris.map(fileOf);
    for (const path of paths) {
      this.changed.add(path);
    }
    const files = changedFiles({ stamps: this.stamps }, new Set(paths));
    this.hide(files);
    this.publish(files);
  }

  diagnosticsIn(uri: string): Diagnostic[] {
    const findings = this.shownIn(this.isNew, uri).filter(({ code }) => !this.isHidden(code));
    return limited(findings.map((finding) => candidateFor(finding, () => rangeOf(finding))));
  }

  /** What a document shows that was opened just now, until it has been searched itself: or a problem would vanish when somebody clicks on it. */
  problemsIn(document: OpenDocument): FoundProblem[] {
    return this.shownIn(this.found, document.uri).flatMap((finding) => {
      const { code, details, severity, key } = finding;
      const { start, end } = rangeOf(finding);
      return isReportedCode(code) && !isAboutProject(code)
        ? [{ code, details, severity, key, start: document.offset(start), end: document.offset(end) }]
        : []; // errors of syntax are found at once
    });
  }

  /** What nothing in the project uses. No document can say it about itself, so it stays while the document is open, until that is saved. */
  unusedIn(document: OpenDocument): FoundProblem[] {
    return unusedInDocument(document, this.shownIn(this.found, document.uri));
  }

  private take({ project, found }: Judged) {
    this.found = new Map(found.files.map(({ file, findings }) => [file, findings]));
    this.isUnusedMissing = found.unused === undefined && wantsUnused(project.settings);
    this.stamps = found.stamps;
    this.old.clear();
    this.hide(changedFiles(found, this.changed));
    this.compare();
  }

  /** In a pass of its own, because nobody should wait for it. */
  private addUnusedLater(told: Told) {
    const { console } = this.session.connection;
    this.addUnused(told).catch((error) =>
      console.error(`The search for unused code failed: ${error instanceof Error ? error.stack : error}`),
    );
  }

  private async addUnused(told: Told) {
    const { run } = this;
    const { project, check } = told;
    const { unusedSearch, baselineFile, connection } = this.session;
    const asker = { stopped: () => run !== this.run, progress: () => {} };
    const searched = await unusedSearch.find(project, asker).catch(notAbleBy);
    if (run !== this.run) {
      return;
    }
    told.isSearchingUnused = false;
    const tell = (news: UnusedNews) => void connection.sendNotification('cal/project/unusedSearched', news);
    if ('outcome' in searched) {
      tell(searched);
      return;
    }
    const { unused, failed, stamps } = searched;
    if (!unused) {
      tell({ outcome: 'notAble', reason: reasonFor(failed) });
      return;
    }
    // Those of files that arrived since the check, because what is found in them has to go when they change.
    this.stamps = new Map([...stamps, ...this.stamps]);
    this.hide(changedFiles({ stamps }, this.changed));
    const files = [...this.found].map(([file, findings]) => ({ file, findings: [...findings] }));
    this.found = new Map(withUnused(files, unused).map(({ file, findings }) => [file, findings]));
    this.isUnusedMissing = false;
    const keys = keysOf({ files: withUnused([], unused) }); // in the order of every other search
    told.unused = signatureOf(project, keys);
    this.compare();
    const isNew = baselineFile.accepted.compare(keys).isNew.filter(Boolean).length;
    const unneeded = baselineFile.accepted.countOf(isAboutProject) - (keys.length - isNew);
    tell({ outcome: 'found', check, isNew, unneeded });
  }

  private shownIn(findings: Findings, uri: string): readonly Finding[] {
    const file = fileOf(uri);
    return this.old.has(file) ? [] : (findings.get(file) ?? []);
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
      if (hasEndedIt && told?.isSearchingUnused && this.isUnusedMissing) {
        this.addUnusedLater(told);
      }
    }
  }

  private async judge({ uses } = { uses: false }): Promise<Judged | Stopped | NotAble> {
    const run = ++this.run;
    this.changed.clear();
    this.hasBaselineChanged = false;
    const { connection, programs, projectFolder, support, patience } = this.session;
    if (projectFolder === undefined) {
      return notAble('Open the folder of the project first.');
    }
    const progress = longWork(connection, 'Checking the project', support.progress, patience);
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
    const all = [...this.found].flatMap(([file, findings]) => findings.map((finding) => ({ file, finding })));
    const { accepted } = this.session.baselineFile;
    const { isNew, unneeded } = accepted.compare(all.map(({ finding }) => finding.key));
    const before = this.isNew;
    const fresh = Map.groupBy(
      all.filter((_, i) => isNew[i]),
      ({ file }) => file,
    );
    this.isNew = new Map([...fresh].map(([file, items]) => [file, items.map(({ finding }) => finding)]));
    this.unneeded = unneeded - (this.isUnusedMissing ? accepted.countOf(isAboutProject) : 0);
    // An open document also has what was accepted, so it may need another look.
    this.publish(new Set([...before.keys(), ...this.isNew.keys(), ...this.openFiles()]));
  }

  private openFiles = () => [...this.session.documents.keys()].map(fileOf);

  private hide(files: readonly string[]) {
    for (const file of files) {
      this.old.add(file);
    }
  }

  /** Something that the check has read is not the same any more, or something is new. */
  private isOutdated({ project, found }: Pick<Judged, 'project' | 'found'>): boolean {
    if (!this.changed.size) {
      return this.hasBaselineChanged;
    }
    const { index } = this.session;
    const known = new Set([...found.stamps.keys()].flatMap((file) => [file, ...foldersAround(file)]));
    const isNew = (path: string) =>
      isInside(path, project.folder) &&
      !known.has(path) &&
      (index.includes(path) ? !isAsRead(found, path) : index.mayHold(path) && isFolder(path));
    return this.hasBaselineChanged || changedFiles(found, this.changed).length > 0 || [...this.changed].some(isNew);
  }

  private isHidden = (code: string) => !isRuleCode(code) && this.session.settings.problemsOff.has(code);

  private summary(judged: Judged): Omit<CheckSummary, 'isSearchingUnused'> {
    const { project, found } = judged;
    const fresh = [...this.isNew.values()].flat();
    const count = (severity: Severity) => fresh.filter((finding) => severityInReport(finding) === severity).length;
    return {
      check: this.run,
      ...(this.session.localFolders().length > 1 && { folder: project.folder }),
      files: found.fileCount,
      isNew: { error: count('error'), warning: count('warning'), hint: count('hint') },
      hidden: fresh.filter(({ code }) => this.isHidden(code)).length,
      accepted: [...this.found.values()].reduce((sum, { length }) => sum + length, -fresh.length),
      unneeded: this.unneeded,
      failed: found.failed.size,
      isOutdated: this.isOutdated(judged),
      hasRules: project.settings.rules !== undefined,
    };
  }

  /** In slices, so that a key is answered between them (Q-PER-1). */
  private publish(files: Iterable<string>) {
    const left = [...files];
    const next = () => {
      const start = performance.now();
      for (let file = left.pop(); file !== undefined; file = left.pop()) {
        this.session.publishCheckedFile(uriOf(file));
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

/** Those that are named, or lie in a folder that is, and are not as they were read. */
function changedFiles(found: Pick<FoundInProject, 'stamps'>, paths: ReadonlySet<string>): string[] {
  return paths.size
    ? [...found.stamps.keys()].filter(
        (file) => [file, ...foldersAround(file)].some((path) => paths.has(path)) && !isAsRead(found, file),
      )
    : [];
}

function signatureOf({ folder, baseline }: Project, keys: readonly FindingKey[]): string {
  const hash = createHash('sha256').update(folder).update(baseline.toText());
  for (const { object, place, code, text } of keys) {
    hash.update(JSON.stringify([object, place, code, text]));
  }
  return hash.digest('hex');
}

const rangeOf = ({ line, character, endLine, endCharacter }: Finding) => ({
  start: { line, character },
  end: { line: endLine, character: endCharacter },
});
