import {
  type CodeProblem,
  type FindingKey,
  type Look,
  type Severity,
  isRuleCode,
  problems,
  reportedProblems,
  syntaxProblems,
} from '@cal/core';
import { type Diagnostic, DiagnosticSeverity, DiagnosticTag } from 'vscode-languageserver/node';
import type { OpenDocument } from '../session/open-document.ts';
import { withKeys, withoutAccepted } from '../session/accepted-problems.ts';
import type { Session } from '../session/session.ts';
import type { Settings } from '../session/settings.ts';

const RULES_URL = 'https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/language/';
/** The chapter that has the rules of each prefix. */
const CHAPTERS: Record<string, string> = {
  FMT: '01-source-format',
  LEX: '02-lexical',
  TYP: '03-types',
  EXP: '04-expressions',
  STM: '05-statements',
  DCL: '06-declarations',
  OBJ: '07-objects',
  SEM: '10-compile-time-rules',
};

const SEVERITY: Record<Look | Severity, DiagnosticSeverity> = {
  error: DiagnosticSeverity.Error,
  warning: DiagnosticSeverity.Warning,
  hint: DiagnosticSeverity.Information,
  faded: DiagnosticSeverity.Hint,
  struck: DiagnosticSeverity.Hint,
};
const TAGS: { [look in Look]?: DiagnosticTag[] } = {
  faded: [DiagnosticTag.Unnecessary],
  struck: [DiagnosticTag.Deprecated],
};

/** A code rule brings its own severity. */
type ShownProblem = CodeProblem & { severity?: Severity; key?: FindingKey };

const RULES: Record<string, { rule: string; message: string; look?: Look }> = { ...problems, ...reportedProblems };

/** VS Code shows no more in one file either. Sending thousands with every key would delay it (Q-PER-1). */
const MAX_SHOWN = 1000;

/** Errors of syntax are found at once; the others are those of the last search. */
export function publishProblems(session: Session, document: OpenDocument) {
  const { connection, settings, deletedObjects } = session;
  const { accepted } = session.baselineFile;
  const ofSyntax = withKeys(document.doc, syntaxProblems(document.doc), accepted);
  const found: ShownProblem[] = [...ofSyntax, ...document.problemsOfMeaning];
  const problems = withoutAccepted(found, accepted)
    .filter(({ code }) => isShown(code, settings))
    .map((problem) => ({ severity: severityOf(problem), make: () => toDiagnostic(document, problem) }));
  const marks = deletedObjects.marksIn(document.uri).map((mark) => ({ severity: mark.severity, make: () => mark }));
  void connection.sendDiagnostics({
    uri: document.uri,
    version: document.version,
    diagnostics: limited([...problems, ...marks]),
  });
}

/** Which code rules count, the project says alone: the build server knows no settings of an editor (Q-COR-5). */
const isShown = (code: string, { problemsOff }: Settings) => isRuleCode(code) || !problemsOff.has(code);

/** A diagnostic that is made only if it is shown. */
interface Candidate {
  severity: DiagnosticSeverity | undefined;
  make(): Diagnostic;
}

function limited(found: Candidate[]): Diagnostic[] {
  if (found.length <= MAX_SHOWN) {
    return found.map(({ make }) => make());
  }
  const rank = ({ severity = DiagnosticSeverity.Error }: Candidate) => severity;
  const errorsFirst = found.toSorted((a, b) => rank(a) - rank(b));
  const shown = errorsFirst.slice(0, MAX_SHOWN - 1).map(({ make }) => make());
  const rest: Diagnostic = {
    range: shown[shown.length - 1].range,
    severity: DiagnosticSeverity.Information,
    source: 'C/AL',
    message: `${found.length - shown.length} more problems are not shown.`,
  };
  return [...shown, rest];
}

const severityOf = ({ code, severity }: ShownProblem): DiagnosticSeverity =>
  SEVERITY[severity ?? RULES[code].look ?? 'error'];

function toDiagnostic(document: OpenDocument, problem: ShownProblem): Diagnostic {
  const { code, start, end, details = [] } = problem;
  const { rule, message, look } = RULES[code];
  const tags = look && TAGS[look];
  return {
    range: document.range(start, end),
    severity: severityOf(problem),
    ...(tags && { tags }),
    source: 'C/AL',
    code,
    codeDescription: { href: `${RULES_URL}${CHAPTERS[rule.slice(0, 3)]}.md` },
    message: message.replace(/\{(\d)\}/g, (_, index) => details[Number(index)] ?? ''),
  };
}
