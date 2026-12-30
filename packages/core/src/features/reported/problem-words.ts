import { problems } from '../../syntax/green.ts';
import type { Look, ProblemDescription } from '../checks/code-problem.ts';
import { type Severity, isRuleCode } from '../rules/code-rules.ts';
import { reportedProblems } from './problem-list.ts';

const DESCRIPTIONS: Record<string, ProblemDescription> = { ...problems, ...reportedProblems };

/** The chapter that has the rules of each prefix. */
const CHAPTERS: Record<string, string> = {
  FMT: '01-source-format',
  LEX: '02-lexical',
  TYP: '03-types',
  EXP: '04-expressions',
  STM: '05-statements',
  DCL: '06-declarations',
  OBJ: '07-objects',
  RES: '09-name-resolution',
  SEM: '10-compile-time-rules',
};
const DOCS_URL = 'https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/';

interface Found {
  code: string;
  details?: string[];
  severity?: Severity;
}

export const messageOf = ({ code, details = [] }: Found): string =>
  DESCRIPTIONS[code].message.replace(/\{(\d)\}/g, (_, index) => details[Number(index)] ?? '');

/** The message with `…` for what differs from one finding to the next. */
export const generalMessageOf = (code: string): string => DESCRIPTIONS[code].message.replace(/\{\d\}/g, '…');

/** Code rules have a page with examples, the others the chapter with their language rule. */
export const pageOf = (code: string): string =>
  isRuleCode(code)
    ? `${DOCS_URL}rules.md#${code}`
    : `${DOCS_URL}language/${CHAPTERS[DESCRIPTIONS[code].rule.slice(0, 3)]}.md`;

/** How it is shown: a code rule brings its own severity. */
export const shownAs = ({ code, severity }: Found): Look | Severity => severity ?? DESCRIPTIONS[code].look ?? 'error';

/** In a report, where nothing can be faded or struck through. */
export function severityInReport(found: Found): Severity {
  const shown = shownAs(found);
  return shown === 'error' || shown === 'warning' ? shown : 'hint';
}
