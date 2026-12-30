import { type CheckSettings, type FindingKey, type Severity, messageOf, severityInReport } from '@cal/core';
import { type FileChoice, type Finding, Index, checkFiles, everyFile, isInside, normalized } from '@cal/workspace';
import { createHash } from 'node:crypto';
import { relative, sep } from 'node:path';
import { NotAbleToCheck, type Project } from './project.ts';

/** The programs of the threads: one reads the files, the other checks them. */
export interface ThreadPrograms {
  worker: string;
  checker: string;
}
/** With lines and characters counted from 1. */
export interface ReportedFinding {
  code: string;
  severity: Severity;
  message: string;
  /** With `/` on every system. */
  file: string;
  line: number;
  character: number;
  endLine: number;
  /** Behind the last character. */
  endCharacter: number;
  key: FindingKey;
  /** The same in every check, wherever it has moved, and different for each finding. */
  fingerprint: string;
}
export interface FoundInFiles {
  findings: ReportedFinding[];
  fileCount: number;
  /** Why something could not be checked. */
  failures: string[];
  /** Links, and files that are no C/AL although their name would allow it. */
  leftOut: string[];
}

const PATIENCE_MS = 1000;

/** Everything that is wrong in the files of a folder. */
export class FindingSearch {
  private readonly programs: ThreadPrograms;
  /** Paths in reports begin here when the project lies inside of it: CI platforms count from the root of the repository. */
  private readonly from: string;

  constructor(programs: ThreadPrograms, currentFolder: string) {
    this.programs = programs;
    this.from = normalized(currentFolder);
  }

  ofProject(project: Project): Promise<FoundInFiles> {
    return this.search(project.folder, project, project.files);
  }

  /** The files of another folder, all of them, by the rules of the project. */
  async elsewhere(folder: string, { settings, encoding }: Project): Promise<FoundInFiles> {
    const found = await this.search(folder, { settings, encoding, patterns: [] });
    return { ...found, findings: ofOneVersion(found.findings) };
  }

  private async search(
    folder: string,
    { settings, encoding, patterns }: Pick<Project, 'settings' | 'encoding' | 'patterns'>,
    files?: Project['files'],
  ): Promise<FoundInFiles> {
    const index = new Index(this.programs.worker);
    try {
      await this.read(index, { folder, encoding, choice: files ?? everyFile });
      const areIdle = files?.areIdle(index.paths(), index.unread()) ?? [];
      const idle = patterns.filter((_, i) => areIdle[i]);
      if (idle.length) {
        throw new NotAbleToCheck(idle.map((pattern) => `No C/AL file fits "${pattern}" in "files".`));
      }
      if (!index.paths().length && !index.unread().length) {
        throw new NotAbleToCheck([`There is no C/AL file in ${folder}.`]);
      }
      return await this.check(index, folder, settings);
    } finally {
      index.stop();
    }
  }

  private async read(index: Index, wanted: { folder: string; encoding: string | undefined; choice: FileChoice }) {
    await index.start([wanted.folder], wanted.encoding, false, wanted.choice);
    while (!(await index.ready(PATIENCE_MS))) {
      // Threads end by themselves, so this does too.
    }
  }

  private async check(index: Index, folder: string, settings: CheckSettings): Promise<FoundInFiles> {
    const { files, failed } = await checkFiles(
      index,
      this.programs.checker,
      { settings },
      { stopped: () => false, progress: () => {} },
    );
    const shown = (path: string) => this.shownPath(path, folder);
    const leftOut = [...index.linksLeftOut(), ...index.others().filter((path) => !failed.has(path))];
    const inOrder = files
      .map(({ file, findings }) => ({ file: shown(file), findings }))
      .sort((a, b) => compareTexts(a.file, b.file));
    const fingerprints = new Fingerprints();
    return {
      findings: inOrder.flatMap(({ file, findings }) =>
        findings.map((finding) => toReported(file, finding, fingerprints)),
      ),
      fileCount: index.paths().length,
      failures: [...failed].map(([path, reason]) => `${shown(path)}: ${reason}`).sort(compareTexts),
      leftOut: leftOut.map(shown).sort(compareTexts),
    };
  }

  private shownPath(path: string, folder: string): string {
    const base = folder === this.from || isInside(folder, this.from) ? this.from : folder;
    return relative(base, path).replaceAll(sep, '/') || '.';
  }
}

const compareTexts = (a: string, b: string) => Number(a > b) - Number(a < b);

/** The originals may be there in several versions. What each of them has once, the project may have once. */
function ofOneVersion(findings: ReportedFinding[]): ReportedFinding[] {
  const equal = Map.groupBy(findings, ({ key }) => JSON.stringify([key.object, key.place, key.code, key.text]));
  return [...equal.values()].flatMap((ones) => {
    const files = [...Map.groupBy(ones, ({ file }) => file).values()];
    return files.reduce((most, inFile) => (inFile.length > most.length ? inFile : most));
  });
}

function toReported(file: string, finding: Finding, fingerprints: Fingerprints): ReportedFinding {
  const { code, line, character, endLine, endCharacter, key } = finding;
  return {
    code,
    severity: severityInReport(finding),
    message: messageOf(finding),
    file,
    line: line + 1,
    character: character + 1,
    endLine: endLine + 1,
    endCharacter: endCharacter + 1,
    key,
    fingerprint: fingerprints.of(file, key),
  };
}

/** GitLab shows findings with one fingerprint as one, so equal ones are numbered in their order. */
class Fingerprints {
  private readonly counts = new Map<string, number>();

  of(file: string, { object, place, code, text }: FindingKey): string {
    // Without an object only the file tells where it is.
    const id = JSON.stringify([object || file, place, code, text]);
    const count = (this.counts.get(id) ?? 0) + 1;
    this.counts.set(id, count);
    return createHash('sha256').update(`${id} ${count}`).digest('hex').slice(0, 32);
  }
}
