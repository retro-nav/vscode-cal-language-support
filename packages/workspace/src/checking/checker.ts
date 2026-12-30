// Looks for problems in files, in a thread of its own, with the same code as the editor (Q-COR-5).
import { type CheckSettings, Meanings, problemsOfProject, usesOfFile } from '@cal/core';
import { type FileJob, serveJobs } from '../jobs/thread-jobs.ts';
import { type FileFindings, findingsIn } from './findings.ts';

export interface Check extends FileJob {
  settings: CheckSettings;
  /** Also what each file declares and uses, for what nothing in the project uses. */
  uses?: boolean;
}

serveJobs<Check, FileFindings>(async (file, texts, { settings, uses }, workspace) => {
  const result = await findingsIn(file, texts, (doc) =>
    workspace.complete(() => {
      const meanings = new Meanings(doc, workspace);
      return {
        problems: problemsOfProject(doc, meanings, settings),
        ...(uses && { uses: usesOfFile(doc, meanings, workspace) }),
      };
    }),
  );
  return result.findings.length || result.failure || uses ? result : undefined;
});
