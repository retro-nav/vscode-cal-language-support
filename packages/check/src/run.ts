import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { Baseline, Severity } from '@cal/core';
import manifest from '../package.json' with { type: 'json' };
import { HELP, type Order, UsageError, readArguments } from './arguments.ts';
import {
  type CheckPrograms,
  NotAbleToCheck,
  type Project,
  changedBaseline,
  folderAt,
  readProject,
  writeBaseline,
} from '@cal/workspace';
import { FindingSearch, type FoundInFiles, type ReportedFinding } from './find.ts';
import { formats } from './reports/formats.ts';

/** What a build server decides by (F-RUL-5). */
export const EXIT = { clean: 0, found: 1, notAble: 2 } as const;
type ExitCode = (typeof EXIT)[keyof typeof EXIT];

export interface Surroundings {
  programs: CheckPrograms;
  currentFolder: string;
  /** For reports, which other programs read. */
  output(text: string): void;
  /** For people. */
  say(text: string): void;
}

const RANK: Record<Severity | 'never', number> = { never: 0, error: 1, warning: 2, hint: 3 };
/** GitHub takes no more in one run: https://docs.github.com/en/code-security/reference/code-scanning/sarif-files/sarif-support */
const MOST_IN_SARIF = 25_000;

/** Of the files that were left out. */
const MOST_NAMED = 5;

export async function run(args: string[], surroundings: Surroundings): Promise<ExitCode> {
  try {
    const order = readArguments(args);
    if (order === 'help') {
      surroundings.output(HELP);
      return EXIT.clean;
    }
    if (order === 'version') {
      surroundings.output(`${manifest.version}\n`);
      return EXIT.clean;
    }
    return await new Check(order, surroundings).run();
  } catch (error) {
    if (!(error instanceof NotAbleToCheck || error instanceof UsageError)) {
      throw error;
    }
    surroundings.say(`${error.message}\n`);
    return EXIT.notAble;
  }
}

class Check {
  private readonly order: Order;
  private readonly surroundings: Surroundings;

  constructor(order: Order, surroundings: Surroundings) {
    this.order = order;
    this.surroundings = surroundings;
  }

  async run(): Promise<ExitCode> {
    this.beginReports();
    const { order, surroundings } = this;
    const project = readProject(folderAt(this.pathOf(order.folder)));
    const search = new FindingSearch(surroundings.programs, surroundings.currentFolder);
    const found =
      order.from === undefined
        ? await search.ofProject(project)
        : await search.elsewhere(folderAt(this.pathOf(order.from)), project);
    const baseline = this.baselineFor(project, found);
    const { isNew, unneeded } = baseline.compare(found.findings.map(({ key }) => key));
    const fresh = found.findings.filter((_, i) => isNew[i]);
    this.report(fresh, found);
    this.summarize(fresh, found, { accepted: found.findings.length - fresh.length, unneeded, project });
    if (found.failures.length) {
      return EXIT.notAble;
    }
    return fresh.some(({ severity }) => this.fails(severity)) ? EXIT.found : EXIT.clean;
  }

  private pathOf = (written: string) => resolve(this.surroundings.currentFolder, written);
  private fails = (severity: Severity) => RANK[severity] <= RANK[this.order.failOn];

  /** Whatever ends this program, every report says that it is incomplete, and none is left from the run before. */
  private beginReports() {
    for (const { format, file } of this.order.reports) {
      const path = file === undefined ? undefined : this.pathOf(file);
      const old = path === undefined ? undefined : statSync(path, { throwIfNoEntry: false });
      if (path === undefined || (old && !old.isFile())) {
        continue;
      }
      try {
        this.write(path, formats[format](this.contentOf([], false)));
      } catch (error) {
        this.surroundings.say(`${(error as Error).message}\n`); // the others are written all the same
      }
    }
  }

  /** What could not be read may still hold what was accepted, so then nothing is written. */
  private baselineFor(project: Project, { findings, failures }: FoundInFiles): Baseline {
    const { change } = this.order;
    const { baseline } = project;
    const { say } = this.surroundings;
    if (!change) {
      return baseline;
    }
    if (failures.length) {
      say('The baseline was not changed, because not everything could be checked.\n');
      return baseline;
    }
    const keys = findings.map(({ key }) => key);
    const changed = changedBaseline(project, change, keys);
    if (!changed) {
      say('The baseline stays as it is.\n');
      return baseline;
    }
    writeBaseline(project, changed);
    say(`The baseline had ${baseline.size} findings, and has ${changed.size} now.\n`);
    return changed;
  }

  private contentOf = (findings: ReportedFinding[], isComplete: boolean) => ({
    findings,
    isComplete,
    fails: this.fails,
    version: manifest.version,
  });

  private report(findings: ReportedFinding[], { failures }: FoundInFiles) {
    const content = this.contentOf(findings, !failures.length);
    for (const { format, file } of this.order.reports) {
      const text = formats[format](content);
      if (file === undefined) {
        this.surroundings.output(text);
      } else {
        this.write(this.pathOf(file), text);
      }
      if (format === 'sarif' && findings.length > MOST_IN_SARIF) {
        this.surroundings.say(`The SARIF report has ${findings.length} findings; GitHub takes ${MOST_IN_SARIF}.\n`);
      }
    }
  }

  private write(path: string, text: string) {
    try {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text);
    } catch (error) {
      throw new NotAbleToCheck([`${path} cannot be written: ${(error as Error).message}`]);
    }
  }

  private summarize(
    fresh: ReportedFinding[],
    { fileCount, failures, leftOut }: FoundInFiles,
    { accepted, unneeded, project }: { accepted: number; unneeded: number; project: Project },
  ) {
    const { say } = this.surroundings;
    const count = (wanted: Severity) => fresh.filter(({ severity }) => severity === wanted).length;
    for (const failure of failures) {
      say(`Not checked: ${failure}\n`);
    }
    if (leftOut.length) {
      const more = leftOut.length > MOST_NAMED ? ` and ${leftOut.length - MOST_NAMED} more` : '';
      say(`No C/AL, or links, which are not followed: ${leftOut.slice(0, MOST_NAMED).join(', ')}${more}.\n`);
    }
    say(`${fileCount} files. New: ${count('error')} errors, ${count('warning')} warnings, ${count('hint')} hints.\n`);
    if (accepted) {
      say(`${accepted} more are accepted by the baseline.\n`);
    }
    if (unneeded && this.order.from === undefined) {
      say(`${unneeded} accepted ones are not found any more: --update removes them from the baseline.\n`);
    }
    if (project.unnamedRules.length) {
      say(`On, though cal-rules.json does not name them: ${project.unnamedRules.join(', ')}.\n`);
    }
  }
}
