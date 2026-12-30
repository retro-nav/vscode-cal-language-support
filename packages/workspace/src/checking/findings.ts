import { CalDocument, type CodeProblem, Lines, syntaxProblems } from '@cal/core';
import type { TextOfFile } from '../jobs/thread-jobs.ts';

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
  /** Why some of it could not be checked; what was found is there all the same. */
  failure?: string;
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

/** What is wrong in the texts of a file. A check that fails on one object takes nothing from the others, nor its errors of syntax. */
export async function findingsIn(
  file: string,
  texts: Iterable<TextOfFile>,
  problemsOfMeaning: (doc: CalDocument) => Promise<CodeProblem[]>,
): Promise<FileFindings> {
  const result: FileFindings = { file, findings: [] };
  for (const { text, line } of texts) {
    const doc = new CalDocument(text);
    const lines = new Lines(text);
    const add = (problems: CodeProblem[]) => {
      for (const problem of problems) {
        result.findings.push(toFinding(problem, lines, line));
      }
    };
    add(syntaxProblems(doc));
    try {
      add(await problemsOfMeaning(doc));
    } catch (error) {
      result.failure ??= `the check failed: ${error}`;
    }
  }
  return result;
}
