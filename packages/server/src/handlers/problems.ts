import { type CalDocument, problems } from '@cal/core';
import { type Diagnostic, DiagnosticSeverity } from 'vscode-languageserver/node';
import type { OpenDocument } from '../session/open-document.ts';
import type { Session } from '../session/session.ts';

const RULES_URL = 'https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/language/';
/** The chapter that has the rules of each prefix. */
const CHAPTERS: Record<string, string> = {
  FMT: '01-source-format',
  LEX: '02-lexical',
  TYP: '03-types',
  EXP: '04-expressions',
  STM: '05-statements',
  DCL: '06-declarations',
  SEM: '10-compile-time-rules',
};

type Problem = ReturnType<CalDocument['problems']>[number];

export function publishProblems({ connection, settings }: Session, document: OpenDocument) {
  const diagnostics = document.doc
    .problems()
    .filter(({ code }) => !settings.problemsOff.has(code))
    .map((problem) => toDiagnostic(document, problem));
  void connection.sendDiagnostics({ uri: document.uri, version: document.version, diagnostics });
}

function toDiagnostic(document: OpenDocument, problem: Problem): Diagnostic {
  const { rule, message } = problems[problem.code];
  const { start, end } = visibleRange(document.doc.text, problem);
  return {
    range: document.range(start, Math.min(end, document.doc.text.length)),
    severity: DiagnosticSeverity.Error,
    source: 'C/AL',
    code: problem.code,
    codeDescription: { href: `${RULES_URL}${CHAPTERS[rule.slice(0, 3)]}.md` },
    message: message.replace('{0}', problem.detail ?? ''),
  };
}

/** Where something is missing there is nothing to underline, so the character before it is marked. */
function visibleRange(text: string, { start, width }: Problem): { start: number; end: number } {
  if (width > 0) {
    return { start, end: start + width };
  }
  const followsText = start > 0 && !/\s/.test(text[start - 1]);
  return followsText ? { start: start - 1, end: start } : { start, end: start + 1 };
}
