import { statSync } from 'node:fs';
import { sep } from 'node:path';
import { type FileFindings, checkFiles } from '../checking/check-files.ts';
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
    const areIdle = files?.areIdle(index.paths(), index.unread()) ?? [];
    const idle = patterns.filter((_, i) => areIdle[i]);
    if (idle.length) {
      throw new NotAbleToCheck(idle.map((pattern) => `No C/AL file fits "${pattern}" in "files".`));
    }
    if (!index.paths().length && !index.unread().length) {
      throw new NotAbleToCheck([`There is no C/AL file in ${folder}.`]);
    }
    const found = await checkFiles(index, programs.checker, { settings }, control);
    return {
      ...found,
      files: found.files.sort((a, b) => compareTexts(withSlashes(a.file), withSlashes(b.file))),
      stamps: index.stampsOfFiles(),
      fileCount: index.paths().length,
      leftOut: [...index.linksLeftOut(), ...index.others().filter((path) => !found.failed.has(path))],
    };
  } finally {
    index.stop();
  }
}

/** Whether a file is still what a check has read. News about it may come late. */
export function isAsRead({ stamps }: Pick<FoundInProject, 'stamps'>, file: string): boolean {
  const stamp = stamps.get(file);
  const now = statSync(file, { throwIfNoEntry: false });
  return stamp ? now?.size === stamp.size && now.mtimeMs === stamp.time : !now?.isFile();
}
