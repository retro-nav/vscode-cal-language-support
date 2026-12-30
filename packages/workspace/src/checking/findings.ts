import {
  CalDocument,
  type CodeProblem,
  type DeclaredThing,
  type FileUses,
  type FindingKey,
  FindingKeys,
  Lines,
  type Severity,
  syntaxProblems,
} from '@cal/core';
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
  /** By this a baseline knows it again. */
  key: FindingKey;
}
type FoundProblem = CodeProblem & Pick<Finding, 'severity'>;
/** With the line and column of its name. */
export interface PlacedThing extends DeclaredThing {
  file: string;
  line: number;
  character: number;
}
/** What the meaning of the names in a text says. */
export interface Judged {
  problems: FoundProblem[];
  uses?: FileUses;
}
export interface FileFindings {
  file: string;
  findings: Finding[];
  /** Why some of it could not be checked; what was found is there all the same. */
  failure?: string;
  /** Of each of its texts, where it is asked for. */
  uses?: (Omit<FileUses, 'declared'> & { declared: PlacedThing[] })[];
}

interface ReadText {
  keys: FindingKeys;
  lines: Lines;
  firstLine: number;
}

function toFinding(problem: FoundProblem, { keys, lines, firstLine }: ReadText): Finding {
  const { code, start, end, details = [], severity } = problem;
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
    key: keys.of(problem),
  };
}

/** What is wrong in the texts of a file. A check that fails on one object takes nothing from the others, nor its errors of syntax. */
export async function findingsIn(
  file: string,
  texts: Iterable<TextOfFile>,
  judge: (doc: CalDocument) => Promise<Judged>,
): Promise<FileFindings> {
  const result: FileFindings = { file, findings: [] };
  for (const { text, line } of texts) {
    const doc = new CalDocument(text);
    const read = { keys: new FindingKeys(doc), lines: new Lines(text), firstLine: line };
    const add = (problems: FoundProblem[]) => {
      for (const problem of problems) {
        result.findings.push(toFinding(problem, read));
      }
    };
    add(syntaxProblems(doc));
    try {
      const { problems, uses } = await judge(doc);
      add(problems);
      if (uses) {
        const declared = uses.declared.map((thing) => {
          const from = read.lines.position(thing.start);
          return { ...thing, file, line: line + from.line, character: from.character };
        });
        result.uses = [...(result.uses ?? []), { ...uses, declared }];
      }
    } catch (error) {
      result.failure ??= `the check failed: ${error}`;
    }
  }
  return result;
}
