import { type Look, type Severity, isAboutProject, lookOf, messageOf, pageOf, shownAs } from '@cal/core';
import { type Diagnostic, DiagnosticSeverity, DiagnosticTag, type Range } from 'vscode-languageserver/node';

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

/** VS Code shows no more in one file either. Sending thousands with every key would delay it (Q-PER-1). */
const MAX_SHOWN = 1000;

/** What is wrong somewhere; a code rule brings its own severity. */
interface Found {
  code: string;
  details?: string[];
  severity?: Severity;
}
/** A diagnostic that is made only if it is shown. */
export interface Candidate {
  severity: DiagnosticSeverity | undefined;
  make(): Diagnostic;
}

export const candidateFor = (found: Found, rangeOf: () => Range): Candidate => {
  const severity = SEVERITY[shownAs(found)];
  return { severity, make: () => toDiagnostic(found, severity, rangeOf()) };
};

function toDiagnostic(found: Found, severity: DiagnosticSeverity, range: Range): Diagnostic {
  const { code } = found;
  const look = isAboutProject(code) ? 'faded' : lookOf(code);
  const tags = look && TAGS[look];
  return {
    range,
    severity,
    ...(tags && { tags }),
    source: 'C/AL',
    code,
    codeDescription: { href: pageOf(code) },
    message: messageOf(found),
  };
}

/** Errors first, if they are too many. */
export function limited(found: Candidate[]): Diagnostic[] {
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
