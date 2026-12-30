import { type FileFindings, checkFiles } from '../checking/check-files.ts';
import { everyFile } from '../files/project-files.ts';
import { Index } from '../index/workspace-index.ts';
import type { WorkControl } from '../jobs/file-work.ts';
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
}
type Searched = Pick<Project, 'folder' | 'settings' | 'encoding'> & Partial<Pick<Project, 'files' | 'patterns'>>;

const PATIENCE_MS = 200;

/** Everything that is wrong in the files of a project, as they are saved: the editor and the build server ask here, so they find the same (Q-COR-5). */
export async function searchProject(
  programs: CheckPrograms,
  { folder, settings, encoding, files, patterns = [] }: Searched,
  control: WorkControl,
): Promise<FoundInProject> {
  const index = new Index(programs.worker);
  try {
    await index.start([folder], encoding, false, files ?? everyFile);
    while (!(await index.ready(PATIENCE_MS))) {
      if (control.stopped()) {
        return { files: [], fileCount: 0, failed: new Map(), leftOut: [] };
      }
    }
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
      fileCount: index.paths().length,
      leftOut: [...index.linksLeftOut(), ...index.others().filter((path) => !found.failed.has(path))],
    };
  } finally {
    index.stop();
  }
}
