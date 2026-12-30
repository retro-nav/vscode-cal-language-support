import { CalDocument, type CodeProblem, Lines, type Severity, syntaxProblems } from '@cal/core';
import type { TextOfFile } from '../jobs/thread-jobs.ts';

export interface Finding {
  code: string;
  line: number;
  character: number;
  endLine: number;
  endCharacter: number;
  /** What the message says about this one: `{0}`, `{1}` … */
  details: string[];
  /** Of a code rule; of others the code says it. */
  severity?: Severity;
}
type FoundProblem = CodeProblem & Pick<Finding, 'severity'>;
export interface FileFindings {
  file: string;
  findings: Finding[];
  /** Why some of it could not be checked; what was found is there all the same. */
  failure?: string;
}

function toFinding(
  { code, start, end, details = [], severity }: FoundProblem,
  lines: Lines,
  firstLine: number,
): Finding {
  const from = lines.position(start);
  const to = lines.position(end);
  return {
    code,
    line: firstLine + from.line,
    character: from.character,
    endLine: firstLine + to.line,
    endCharacter: to.character,
    details,
    ...(severity && { severity }),
  };
}

/** What is wrong in the texts of a file. A check that fails on one object takes nothing from the others, nor its errors of syntax. */
export async function findingsIn(
  file: string,
  texts: Iterable<TextOfFile>,
  problemsOfMeaning: (doc: CalDocument) => Promise<FoundProblem[]>,
): Promise<FileFindings> {
  const result: FileFindings = { file, findings: [] };
  for (const { text, line } of texts) {
    const doc = new CalDocument(text);
    const lines = new Lines(text);
    const add = (problems: FoundProblem[]) => {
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
