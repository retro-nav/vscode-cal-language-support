// Looks for problems in files, in a thread of its own, with the same code as the editor (Q-COR-5).
import { Meanings, type TestCodeSigns, problemsToReport } from '@cal/core';
import { type FileJob, serveJobs } from '../jobs/thread-jobs.ts';
import { type FileFindings, findingsIn } from './findings.ts';

export interface Check extends FileJob {
  testCode: TestCodeSigns;
}

serveJobs<Check, FileFindings>(async (file, texts, { testCode }, workspace) => {
  const result = await findingsIn(file, texts, (doc) =>
    workspace.complete(() => [...problemsToReport(doc, new Meanings(doc, workspace), testCode)].flat()),
  );
  return result.findings.length || result.failure ? result : undefined;
});
