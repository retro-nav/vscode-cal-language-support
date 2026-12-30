import { type Stats, promises as fs, statSync } from 'node:fs';
import { basename, dirname, sep } from 'node:path';
import { type FileFindings, checkFiles } from '../checking/check-files.ts';
import { isCalNow } from '../files/disk.ts';
import { everyFile } from '../files/project-files.ts';
import { Index } from '../index/workspace-index.ts';
import type { WorkControl } from '../jobs/file-work.ts';
import type { Stamp } from '../reading/worker.ts';
import { NotAbleToCheck, type Project } from './project.ts';

/** The programs of the threads: one reads the files, the other checks them. */
export interface CheckPrograms {
  worker: string;
  checker: string;
}
export interface FoundInProject {
  files: FileFindings[];
  fileCount: number;
  /** Files and folders that could not be checked, and why. */
  failed: ReadonlyMap<string, string>;
  /** Links, and files that are no C/AL although their name would allow it. */
  leftOut: string[];
  /** Every file as it was when it was read. */
  stamps: ReadonlyMap<string, Stamp>;
}
type Searched = Pick<Project, 'folder' | 'settings' | 'encoding'> & Partial<Pick<Project, 'files' | 'patterns'>>;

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
    const unknown = [...index.unread(), ...index.notFound()];
    const areIdle = files?.areIdle(index.paths(), unknown) ?? [];
    const idle = patterns.filter((_, i) => areIdle[i]);
    if (idle.length) {
      throw new NotAbleToCheck(idle.map((pattern) => `No C/AL file fits "${pattern}" in "files".`));
    }
    if (!index.paths().length && !unknown.length) {
      throw new NotAbleToCheck([`There is no C/AL file in ${folder}.`]);
    }
    const found = await checkFiles(index, programs.checker, { settings }, control);
    const stamps = index.stampsOfFiles();
    const cal = new Set(index.paths());
    const failed = new Map([
      ...(await stillListed(index.notFound())).map((path): [string, string] => [
        path,
        'it was listed, but cannot be found',
      ]),
      ...(await changedSince(stamps))
        .filter((path) => cal.has(path) || isCalNow(path))
        .map((path): [string, string] => [path, 'it changed during the check']),
      ...found.failed,
    ]);
    return {
      failed,
      files: found.files.sort((a, b) => compareTexts(withSlashes(a.file), withSlashes(b.file))),
      stamps,
      fileCount: index.paths().length,
      leftOut: [...index.linksLeftOut(), ...index.others().filter((path) => !failed.has(path))],
    };
  } finally {
    index.stop();
  }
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

/** What was deleted meanwhile is missing in its folder as well, and nobody needs it. */
async function stillListed(paths: readonly string[]): Promise<string[]> {
  const listed = await Promise.all(
    paths.map((path) =>
      fs.readdir(dirname(path)).then(
        (names) => names.includes(basename(path)),
        (error: NodeJS.ErrnoException) => error.code !== 'ENOENT',
      ),
    ),
  );
  return paths.filter((_, i) => listed[i]);
}
