// Looks for problems in files, in a thread of its own, with the same code as the editor (Q-COR-5).
import { type CheckSettings, Meanings, problemsToReport } from '@cal/core';
import { type FileJob, serveJobs } from '../jobs/thread-jobs.ts';
import { type FileFindings, findingsIn } from './findings.ts';

export interface Check extends FileJob {
  settings: CheckSettings;
}

serveJobs<Check, FileFindings>(async (file, texts, { settings }, workspace) => {
  const result = await findingsIn(file, texts, (doc) =>
    workspace.complete(() => [...problemsToReport(doc, new Meanings(doc, workspace), settings)].flat()),
  );
  return result.findings.length || result.failure ? result : undefined;
});
