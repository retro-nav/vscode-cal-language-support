import type { Look, ProblemDescription } from '../checks/code-problem.ts';
import { languageProblems } from '../checks/language-problems.ts';
import { codeRules } from '../rules/code-rules.ts';

/** What is shown to users beside the errors of syntax. What other checks find is only measured, until it is proven that C/SIDE rejects it (OQ-15). */
export const reportedProblems = { ...languageProblems, ...codeRules };

export type ReportedProblemCode = keyof typeof reportedProblems;

const descriptions: Record<string, ProblemDescription> = reportedProblems;

export const isReportedCode = (code: string): code is ReportedProblemCode => Object.hasOwn(reportedProblems, code);

/** How it is shown; undefined for an error. */
export const lookOf = (code: string): Look | undefined => (isReportedCode(code) ? descriptions[code].look : undefined);

export const isNeverSilenced = (code: ReportedProblemCode): boolean => descriptions[code].neverSilenced === true;

/** Undefined where only the statement around it counts. */
export const dependencyOf = (code: string): ProblemDescription['dependsOn'] =>
  isReportedCode(code) ? descriptions[code].dependsOn : undefined;
