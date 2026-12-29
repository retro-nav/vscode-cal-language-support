import { type CalDocument, type CodeProblem, type Look, isOnAtFirst, problems, reportedProblems } from '@cal/core';
import { type Diagnostic, DiagnosticSeverity, DiagnosticTag } from 'vscode-languageserver/node';
import type { OpenDocument } from '../session/open-document.ts';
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

const SEVERITY: Record<Look, DiagnosticSeverity> = {
  warning: DiagnosticSeverity.Warning,
  hint: DiagnosticSeverity.Information,
  faded: DiagnosticSeverity.Hint,
  struck: DiagnosticSeverity.Hint,
};
const TAGS: { [look in Look]?: DiagnosticTag[] } = {
  faded: [DiagnosticTag.Unnecessary],
  struck: [DiagnosticTag.Deprecated],
};

const RULES: Record<string, { rule: string; message: string; look?: Look }> = { ...problems, ...reportedProblems };

/** VS Code shows no more in one file either. Sending thousands with every key would delay it (Q-PER-1). */
const MAX_SHOWN = 1000;

type SyntaxProblem = ReturnType<CalDocument['problems']>[number];

/** Errors of syntax are found at once; the others are those of the last search. */
export function publishProblems({ connection, settings, deletedObjects }: Session, document: OpenDocument) {
  const { text } = document.doc;
  const found = [...document.doc.problems().map((problem) => withPlace(text, problem)), ...document.problemsOfMeaning];
  const problems = found
    .filter(({ code }) => isShown(code, settings))
    .map((problem) => ({ severity: severityOf(problem.code), make: () => toDiagnostic(document, problem) }));
  const marks = deletedObjects.marksIn(document.uri).map((mark) => ({ severity: mark.severity, make: () => mark }));
  void connection.sendDiagnostics({
    uri: document.uri,
    version: document.version,
    diagnostics: limited([...problems, ...marks]),
  });
}

const isShown = (code: string, { problemsOff, problemsOn }: Settings) =>
  !problemsOff.has(code) && (isOnAtFirst(code) || problemsOn.has(code));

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

function severityOf(code: string): DiagnosticSeverity {
  const { look } = RULES[code];
  return look ? SEVERITY[look] : DiagnosticSeverity.Error;
}

function toDiagnostic(document: OpenDocument, { code, start, end, details = [] }: CodeProblem): Diagnostic {
  const { rule, message, look } = RULES[code];
  const tags = look && TAGS[look];
  return {
    range: document.range(start, end),
    severity: severityOf(code),
    ...(tags && { tags }),
    source: 'C/AL',
    code,
    codeDescription: { href: `${RULES_URL}${CHAPTERS[rule.slice(0, 3)]}.md` },
    message: message.replace(/\{(\d)\}/g, (_, index) => details[Number(index)] ?? ''),
  };
}

/** Where something is missing there is nothing to underline, so the character before it is marked. */
function withPlace(text: string, { code, start, width, detail = '' }: SyntaxProblem): CodeProblem {
  const details = [detail];
  if (width > 0) {
    return { code, start, end: Math.min(start + width, text.length), details };
  }
  const followsText = start > 0 && !/\s/.test(text[start - 1]);
  return followsText
    ? { code, start: start - 1, end: start, details }
    : { code, start, end: Math.min(start + 1, text.length), details };
}
