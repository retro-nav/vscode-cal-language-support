import { type Baseline, isAboutProject } from '@cal/core';
import {
  type Finding,
  type FoundInProject,
  type UnusedInProject,
  foldersAround,
  isAsRead,
  withUnused,
} from '@cal/workspace';

type Findings = ReadonlyMap<string, readonly Finding[]>;
type Stamps = FoundInProject['stamps'];

const byFile = (files: FoundInProject['files']): Findings =>
  new Map(files.map(({ file, findings }) => [file, findings]));

/** What the last check of the project has found, and what of it the baseline does not accept. */
export class CheckedFindings {
  private found: Findings = new Map();
  private isNew: Findings = new Map();
  private stamps: Stamps = new Map();
  /** Files that changed since they were checked. What was found there is not shown, but still counts for what is new elsewhere. */
  private readonly old = new Set<string>();
  /** What nothing uses is not among what was found, although a rule asks for it. */
  private isUnusedMissing = false;
  private notFound = 0;

  take({ files, stamps }: Pick<FoundInProject, 'files' | 'stamps'>, isUnusedMissing: boolean) {
    this.found = byFile(files);
    this.stamps = stamps;
    this.isUnusedMissing = isUnusedMissing;
    this.old.clear();
  }

  addUnused(unused: readonly UnusedInProject[], stamps: Stamps) {
    // Those of files that arrived since the check, because what is found in them has to go when they change.
    this.stamps = new Map([...stamps, ...this.stamps]);
    const files = [...this.found].map(([file, findings]) => ({ file, findings: [...findings] }));
    this.found = byFile(withUnused(files, unused));
    this.isUnusedMissing = false;
  }

  clear() {
    this.found = new Map();
    this.isNew = new Map();
  }

  /** Of the files and folders that somebody has touched, those files that are not as they were read. */
  markOld(touched: ReadonlySet<string>, stamps = this.stamps): string[] {
    const files = changedFiles({ stamps }, touched);
    for (const file of files) {
      this.old.add(file);
    }
    return files;
  }

  compare(accepted: Baseline) {
    const all = [...this.found].flatMap(([file, findings]) => findings.map((finding) => ({ file, finding })));
    const { isNew, unneeded } = accepted.compare(all.map(({ finding }) => finding.key));
    const fresh = Map.groupBy(
      all.filter((_, i) => isNew[i]),
      ({ file }) => file,
    );
    this.isNew = new Map([...fresh].map(([file, items]) => [file, items.map(({ finding }) => finding)]));
    this.notFound = unneeded - (this.isUnusedMissing ? accepted.countOf(isAboutProject) : 0);
  }

  allIn = (file: string) => this.shownIn(this.found, file);
  newIn = (file: string) => this.shownIn(this.isNew, file);

  get filesWithNew(): string[] {
    return [...this.isNew.keys()];
  }
  get allNew(): Finding[] {
    return [...this.isNew.values()].flat();
  }
  get acceptedCount(): number {
    return [...this.found.values()].reduce((sum, { length }) => sum + length, 0) - this.allNew.length;
  }
  /** Accepted, and not found any more. */
  get unneededCount(): number {
    return this.notFound;
  }

  private shownIn(findings: Findings, file: string): readonly Finding[] {
    return this.old.has(file) ? [] : (findings.get(file) ?? []);
  }
}

/** Those that are named, or lie in a folder that is, and are not as they were read. */
export function changedFiles(found: Pick<FoundInProject, 'stamps'>, paths: ReadonlySet<string>): string[] {
  return paths.size
    ? [...found.stamps.keys()].filter(
        (file) => [file, ...foldersAround(file)].some((path) => paths.has(path)) && !isAsRead(found, file),
      )
    : [];
}
