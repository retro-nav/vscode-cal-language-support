// Looks for problems in files, in a thread of its own, with the same code as the editor (Q-COR-5).
import {
  CalDocument,
  type CodeProblem,
  Lines,
  Meanings,
  type TestCodeSigns,
  problemsToReport,
  syntaxProblems,
} from '@cal/core';
import { type FileJob, serveJobs } from '../jobs/thread-jobs.ts';

export interface Check extends FileJob {
  testCode: TestCodeSigns;
}
export interface Finding {
  code: string;
  line: number;
  character: number;
  endLine: number;
  endCharacter: number;
  /** What the message says about this one: `{0}`, `{1}` … */
  details: string[];
}
export interface FileFindings {
  file: string;
  findings: Finding[];
}

function toFinding({ code, start, end, details = [] }: CodeProblem, lines: Lines, firstLine: number): Finding {
  const from = lines.position(start);
  const to = lines.position(end);
  return {
    code,
    line: firstLine + from.line,
    character: from.character,
    endLine: firstLine + to.line,
    endCharacter: to.character,
    details,
  };
}

serveJobs<Check, FileFindings>(async (file, texts, { testCode }, workspace) => {
  const findings: Finding[] = [];
  for (const { text, line } of texts) {
    const doc = new CalDocument(text);
    const ofMeaning = await workspace.complete(() =>
      [...problemsToReport(doc, new Meanings(doc, workspace), testCode)].flat(),
    );
    const lines = new Lines(text);
    for (const problem of [...syntaxProblems(doc), ...ofMeaning]) {
      findings.push(toFinding(problem, lines, line));
    }
  }
  return findings.length ? { file, findings } : undefined;
});
