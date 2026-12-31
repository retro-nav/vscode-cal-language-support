import { type CodeProblem, type FindingKey, FindingKeys, type Severity, syntaxProblems } from '@cal/core';
import type { Diagnostic } from 'vscode-languageserver/node';
import { withKeys, withoutAccepted } from './accepted-problems.ts';
import { candidateFor, limited } from './diagnostics.ts';
import type { OpenDocument } from './open-document.ts';
import { isHiddenProblem } from './settings.ts';
import type { Workbench } from './workbench.ts';

type ShownProblem = CodeProblem & { severity?: Severity; key?: FindingKey };

/** What no document finds in itself. */
interface FoundElsewhere {
  /** Names of deleted objects. */
  deletedIn(uri: string): Diagnostic[];
  /** What the check of the project has left in a file. */
  checkedIn(uri: string): Diagnostic[];
}

/** Tells the editor all that is known to be wrong in one file, because each message replaces the one before. */
export class ProblemPublisher {
  private readonly workbench: Workbench;
  private readonly elsewhere: FoundElsewhere;

  constructor(workbench: Workbench, elsewhere: FoundElsewhere) {
    this.workbench = workbench;
    this.elsewhere = elsewhere;
  }

  /** Errors of syntax are found at once; the others are those of the last search. */
  publish(document: OpenDocument) {
    const { connection, settings } = this.workbench;
    const { accepted } = this.workbench.baselineFile;
    const ofSyntax = withKeys(syntaxProblems(document.doc), new FindingKeys(document.doc), accepted);
    const found: ShownProblem[] = [...ofSyntax, ...document.problemsOfMeaning, ...document.unused];
    const problems = withoutAccepted(found, accepted)
      .filter(({ code }) => !isHiddenProblem(code, settings))
      .map((problem) => candidateFor(problem, () => document.range(problem.start, problem.end)));
    const marks = this.elsewhere.deletedIn(document.uri).map((mark) => ({ severity: mark.severity, make: () => mark }));
    void connection.sendDiagnostics({
      uri: document.uri,
      version: document.version,
      diagnostics: limited([...problems, ...marks]),
    });
  }

  /** For a file that is not open. An open document shows its problems itself. */
  publishClosed(uri: string) {
    if (!this.workbench.documentOf(uri)) {
      const diagnostics = [...this.elsewhere.deletedIn(uri), ...this.elsewhere.checkedIn(uri)];
      void this.workbench.connection.sendDiagnostics({ uri, diagnostics });
    }
  }
}
