// Checks the conformance cases: naming, files, open questions, coverage; and that no C/AL was copied from NAV or CRONUS.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CASES, checkCases } from './cases.ts';
import { findCopies } from './copies.ts';
import { checkCoverage } from './coverage.ts';
import { readOpenQuestions, readRules, rulesInTable } from './rules.ts';

const rules = readRules();
const { count, covered, problems, notes } = checkCases(rules, readOpenQuestions());
for (const note of notes) {
  console.log(note);
}
problems.push(...checkCoverage(new Set(rules.keys()), covered));

const planned = new Set(rulesInTable(readFileSync(join(CASES, 'README.md'), 'utf8')).filter((rule) => rules.has(rule)));
const missing = [...planned].filter((rule) => !covered.has(rule));
console.log(
  `${count} cases for ${covered.size} of ${rules.size} rules; ${planned.size - missing.length} of ${planned.size} planned rules covered`,
);
if (missing.length) {
  console.log(`planned, no case yet: ${missing.join(' ')}`);
}

problems.push(...findCopies());
if (problems.length) {
  console.error([...new Set(problems)].join('\n'));
  process.exit(1);
}
