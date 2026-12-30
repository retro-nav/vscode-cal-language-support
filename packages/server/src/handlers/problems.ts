import { type CodeProblem, type FindingKey, FindingKeys, type Severity, isRuleCode, syntaxProblems } from '@cal/core';
import { withKeys, withoutAccepted } from '../session/accepted-problems.ts';
import { candidateFor, limited } from '../session/diagnostics.ts';
import type { OpenDocument } from '../session/open-document.ts';
import type { Session } from '../session/session.ts';
import type { Settings } from '../session/settings.ts';

type ShownProblem = CodeProblem & { severity?: Severity; key?: FindingKey };

/** Errors of syntax are found at once; the others are those of the last search. */
export function publishProblems(session: Session, document: OpenDocument) {
  const { connection, settings, deletedObjects } = session;
  const { accepted } = session.baselineFile;
  const ofSyntax = withKeys(syntaxProblems(document.doc), new FindingKeys(document.doc), accepted);
  const found: ShownProblem[] = [...ofSyntax, ...document.problemsOfMeaning, ...document.unused];
  const problems = withoutAccepted(found, accepted)
    .filter(({ code }) => isShown(code, settings))
    .map((problem) => candidateFor(problem, () => document.range(problem.start, problem.end)));
  const marks = deletedObjects.marksIn(document.uri).map((mark) => ({ severity: mark.severity, make: () => mark }));
  void connection.sendDiagnostics({
    uri: document.uri,
    version: document.version,
    diagnostics: limited([...problems, ...marks]),
  });
}

/** Which code rules count, the project says alone: the build server knows no settings of an editor (Q-COR-5). */
const isShown = (code: string, { problemsOff }: Settings) => isRuleCode(code) || !problemsOff.has(code);
