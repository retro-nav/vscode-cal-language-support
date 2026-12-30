// Looks for problems in files, in a thread of its own, with the same code as the editor (Q-COR-5).
import { type CheckSettings, Meanings, problemsOfProject, usesOfFile } from '@cal/core';
import { type FileJob, serveJobs } from '../jobs/thread-jobs.ts';
import { type FileFindings, findingsIn } from './findings.ts';

export interface Check extends FileJob {
  settings: CheckSettings;
  problems: boolean;
  /** Also what each file declares and uses, for what nothing in the project uses. */
  uses?: boolean;
}

serveJobs<Check, FileFindings>(async (file, texts, { settings, problems: wantsProblems, uses }, workspace) => {
  const result = await findingsIn(file, texts, async (doc) => {
    let meanings = new Meanings(doc, workspace);
    const problems = !wantsProblems
      ? []
      : await workspace.complete(() => {
          meanings = new Meanings(doc, workspace);
          return problemsOfProject(doc, meanings, settings);
        });
    if (!uses) {
      return { problems };
    }
    // Apart from the problems, so that those are not looked for again when an object that only a property names has to be fetched.
    const found = await workspace.complete(() => {
      const known = meanings;
      meanings = new Meanings(doc, workspace);
      return usesOfFile(doc, known);
    });
    return { problems, uses: found };
  });
  return result.findings.length || result.failure || uses ? result : undefined;
});
