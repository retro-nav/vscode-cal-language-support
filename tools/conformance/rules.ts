import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const FOLDER = 'docs/language';
const DEFINITION = /\*\*((?:FMT|LEX|TYP|EXP|STM|DCL|OBJ|PRP|RES|SEM)-\d+)\*\*/;

/** The text of each rule, from its ID to the next one. */
export function readRules(): Map<string, string> {
  const rules = new Map<string, string>();
  for (const file of readdirSync(FOLDER).filter((name) => /^\d\d-/.test(name))) {
    const [, ...parts] = readFileSync(join(FOLDER, file), 'utf8').split(DEFINITION);
    for (let i = 0; i < parts.length; i += 2) {
      rules.set(parts[i], parts[i + 1]);
    }
  }
  return rules;
}

export function readOpenQuestions(): Set<string> {
  const [open] = readFileSync(join(FOLDER, 'open-questions.md'), 'utf8').split('## Settled');
  return new Set([...open.matchAll(/^\| \*\*(OQ-\d+)\*\*/gm)].map(([, question]) => question));
}

export const groupOf = (rule: string): string => rule.slice(0, 3);
export const numberOf = (rule: string): number => Number(rule.slice(4));

/** The first cells of table rows that hold a rule. */
export const rulesInTable = (text: string): string[] =>
  [...text.matchAll(/^\| ([A-Z]{3}-\d+) \|/gm)].map(([, rule]) => rule);
