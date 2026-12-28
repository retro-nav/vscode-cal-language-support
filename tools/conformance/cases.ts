import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { groupOf } from './rules.ts';

export const CASES = 'conformance';
const CASE_NAME = /^([A-Z]{3}-\d+)-[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface CaseResults {
  count: number;
  /** The rules that have a case. */
  covered: Set<string>;
  problems: string[];
  notes: string[];
}

const folders = (path: string) =>
  readdirSync(path, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);

/** Checks the names and the files of all cases, and what they assume about open questions. */
export function checkCases(rules: Map<string, string>, openQuestions: Set<string>): CaseResults {
  const results: CaseResults = { count: 0, covered: new Set(), problems: [], notes: [] };
  for (const group of folders(CASES)) {
    for (const name of folders(join(CASES, group))) {
      results.count++;
      const folder = join(CASES, group, name);
      const rule = CASE_NAME.exec(name)?.[1];
      const text = rule && rules.get(rule);
      results.problems.push(...nameProblems(folder, group, rule, text !== undefined));
      if (rule && text !== undefined) {
        results.covered.add(rule);
        checkFiles(folder, { rule, text }, openQuestions, results);
      }
    }
  }
  return results;
}

function nameProblems(folder: string, group: string, rule: string | undefined, isDefined: boolean): string[] {
  if (!rule) {
    return [`${folder}: name is not <rule>-<short-name>`];
  }
  return [
    ...(groupOf(rule) === group ? [] : [`${folder}: belongs in ${groupOf(rule)}`]),
    ...(isDefined ? [] : [`${folder}: ${rule} is not defined`]),
  ];
}

function checkFiles(
  folder: string,
  { rule, text }: { rule: string; text: string },
  openQuestions: Set<string>,
  { problems, notes }: CaseResults,
) {
  if (!existsSync(join(folder, 'input.txt'))) {
    problems.push(`${folder}: no input.txt`);
  }
  let expected: { assumes?: string };
  try {
    expected = JSON.parse(readFileSync(join(folder, 'expected.json'), 'utf8'));
  } catch (error) {
    problems.push(`${folder}: expected.json: ${error instanceof Error ? error.message : error}`);
    return;
  }
  const { assumes } = expected;
  if (assumes) {
    if (!openQuestions.has(assumes)) {
      problems.push(`${folder}: assumes ${assumes}, which is not an open question; check the case against the answer`);
    }
    return;
  }
  const question = [...text.matchAll(/OQ-\d+/g)].map(([id]) => id).find((id) => openQuestions.has(id));
  if (!question || !text.includes('[OPEN]')) {
    return;
  }
  // A rule can be proven in part. Only the author knows which part a case shows, so then it is a reminder.
  if (/\[(?:MS|PRODUCT|CORPUS|OBS)\]/.test(text)) {
    notes.push(`note: ${folder}: if this shows the open part of ${rule}, add "assumes": "${question}"`);
  } else {
    problems.push(`${folder}: ${rule} is open; add "assumes": "${question}"`);
  }
}
