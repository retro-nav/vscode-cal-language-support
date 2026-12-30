import { type Stats, promises as fs, statSync } from 'node:fs';
import { sep } from 'node:path';
import { type CheckSettings, type Unused, unusedFinding } from '@cal/core';
import {
  type FileFindings,
  type Finding,
  type PlacedThing,
  checkFiles,
  inText,
  whyNotCal,
} from '../checking/check-files.ts';
import { isCalNow } from '../files/disk.ts';
import { listFiles } from '../files/folders.ts';
import { type FileChoice, everyFile } from '../files/project-files.ts';
import { Index } from '../index/workspace-index.ts';
import type { WorkControl } from '../jobs/file-work.ts';
import type { Stamp } from '../reading/worker.ts';
import { NotAbleToCheck, type Project } from './project.ts';

/** The programs of the threads: one reads the files, the other checks them. */
export interface CheckPrograms {
  worker: string;
  checker: string;
}
/** Something that nothing uses, and what the rules of the project say about it. */
export type UnusedInProject = Unused<PlacedThing> & { finding?: Finding };
/** What a search is about. */
export interface Wanted {
  problems: boolean;
  /** What nothing in the project uses. */
  uses: boolean;
}
export interface FoundInProject {
  files: FileFindings[];
  fileCount: number;
  /** Files and folders that could not be checked, and why. */
  failed: ReadonlyMap<string, string>;
  /** Links, and files that are no C/AL although their name would allow it. */
  leftOut: string[];
  /** Where it is asked for, and every file could be read (RES-033). Its findings stand in `files` too. */
  unused?: UnusedInProject[];
  /** Every file as it was when it was read. */
  stamps: ReadonlyMap<string, Stamp>;
}
type Searched = Pick<Project, 'folder' | 'settings' | 'encoding'> & Partial<Pick<Project, 'files' | 'patterns'>>;

export const CHANGED = 'it changed during the check';
const PATIENCE_MS = 200;
/** So many files are asked for their size and time at once. */
const STAT_BATCH = 100;

/** Of equal findings the last are new, so their order may not depend on the system. */
const withSlashes = (path: string) => path.replaceAll(sep, '/');
const compareTexts = (a: string, b: string) => Number(a > b) - Number(a < b);

/** Everything that is wrong in the files of a project, as they are saved: the editor and the build server ask here, so they find the same (Q-COR-5). */
export async function searchProject(
  programs: CheckPrograms,
  { folder, settings, encoding, files, patterns = [] }: Searched,
  control: WorkControl,
  { problems, uses }: Wanted = { problems: true, uses: false },
): Promise<FoundInProject> {
  const index = new Index(programs.worker);
  try {
    const started = index.start([folder], encoding, false, files ?? everyFile);
    started.catch(() => {}); // it is awaited below, after everybody had the chance to stop
    while (!(await index.ready(PATIENCE_MS))) {
      if (control.stopped()) {
        return { files: [], fileCount: 0, failed: new Map(), leftOut: [], stamps: new Map() };
      }
    }
    await started;
    const areIdle = files?.areIdle(index.paths(), index.unread()) ?? [];
    const idle = patterns.filter((_, i) => areIdle[i]);
    if (idle.length) {
      throw new NotAbleToCheck(idle.map((pattern) => `No C/AL file fits "${pattern}" in "files".`));
    }
    if (!index.paths().length && !index.unread().length) {
      throw new NotAbleToCheck([`There is no C/AL file in ${folder}.`]);
    }
    const found = await checkFiles(index, programs.checker, { settings, problems, uses }, control);
    const stamps = index.stampsOfFiles();
    const cal = new Set(index.paths());
    // A new file may use what seems unused.
    const arrived = uses ? await arrivedSince(stamps, folder, files ?? everyFile) : [];
    const failed = new Map([
      ...[...(await changedSince(stamps)), ...arrived]
        .filter((path) => cal.has(path) || isCalNow(path) || whyNotCal(path) !== undefined)
        .map((path): [string, string] => [path, CHANGED]),
      ...found.failed,
    ]);
    const unused = failed.size
      ? undefined
      : found.unused?.map((thing): UnusedInProject => ({ ...thing, finding: findingFor(thing, settings) }));
    return {
      failed,
      files: withUnused(problems ? found.files : [], unused),
      unused,
      stamps,
      fileCount: index.paths().length,
      leftOut: [...index.linksLeftOut(), ...index.others().filter((path) => !failed.has(path))],
    };
  } finally {
    index.stop();
  }
}

function findingFor(thing: Unused<PlacedThing>, settings: CheckSettings): Finding | undefined {
  const { line, character, start, end } = thing;
  const found = unusedFinding(thing, settings);
  return found && { ...found, line, character, endLine: line, endCharacter: character + end - start };
}

/** Adds what the rules say about unused things to the findings of their files. */
export function withUnused(files: readonly FileFindings[], unused: readonly UnusedInProject[] = []): FileFindings[] {
  const byFile = new Map(files.map(({ file, findings }) => [file, [...findings]]));
  for (const { file, finding } of unused) {
    if (finding) {
      const findings = byFile.get(file) ?? [];
      findings.push(finding);
      byFile.set(file, findings);
    }
  }
  return [...byFile]
    .map(([file, findings]) => ({ file, findings: findings.sort(inText) }))
    .sort((a, b) => compareTexts(withSlashes(a.file), withSlashes(b.file)));
}

/** Whether a file is still what a check has read. News about it may come late. */
export function isAsRead({ stamps }: Pick<FoundInProject, 'stamps'>, file: string): boolean {
  try {
    return fits(stamps.get(file), statSync(file, { throwIfNoEntry: false }));
  } catch {
    return false; // it is there, and nobody can say what it is
  }
}

const fits = (stamp: Stamp | undefined, now: Stats | undefined) =>
  stamp ? now?.size === stamp.size && now.mtimeMs === stamp.time : !now?.isFile();

async function arrivedSince(stamps: FoundInProject['stamps'], folder: string, choice: FileChoice): Promise<string[]> {
  const files = await listFiles(folder, {
    isWanted: () => true,
    mayHold: (inner) => choice.mayHold(inner),
    failed: () => {}, // the index has said so already
    linkFound: () => {},
  });
  return (files ?? []).filter((file) => choice.accepts(file) && !stamps.has(file));
}

/** Files that are not as they were read. The editor may ask, so nothing waits for the disk (Q-PER-4). */
async function changedSince(stamps: FoundInProject['stamps']): Promise<string[]> {
  const all = [...stamps];
  const changed: string[] = [];
  for (let i = 0; i < all.length; i += STAT_BATCH) {
    const batch = all.slice(i, i + STAT_BATCH);
    const stats = await Promise.all(batch.map(([file]) => fs.stat(file).catch(() => undefined)));
    changed.push(...batch.filter(([, stamp], n) => !fits(stamp, stats[n])).map(([file]) => file));
  }
  return changed;
}
