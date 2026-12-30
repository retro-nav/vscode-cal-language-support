import { readFileSync } from 'node:fs';
import { groupOf, numberOf, rulesInTable } from './rules.ts';

const SYNTAX = 'specs/001-syntax.md';
const OTHER_SPECS = [
  'specs/002-meaning.md',
  'specs/003-writing.md',
  'specs/004-checking.md',
  'specs/005-project-checks.md',
  'specs/006-unused-and-untranslated.md',
  'specs/007-rule-sets.md',
];
const SYNTAX_GROUPS = new Set(['FMT', 'LEX', 'STM', 'DCL', 'PRP']);
/** Up to this one the rules about expressions are about syntax. */
const LAST_SYNTAX_EXPRESSION = 12;

/** A milestone proves every rule it names, or says which of them have no case and why. */
export function checkCoverage(rules: Set<string>, covered: Set<string>): string[] {
  return [SYNTAX, ...OTHER_SPECS].flatMap((spec) => checkSpec(spec, rules, covered));
}

function checkSpec(spec: string, rules: Set<string>, covered: Set<string>): string[] {
  const text = readFileSync(spec, 'utf8');
  const scope = spec === SYNTAX ? [...rules].filter(isSyntax) : namedRules(text, rules);
  const without = rulesWithoutCase(text);
  const proven = scope.filter((rule) => covered.has(rule));
  console.log(
    `${spec}: ${scope.length} rules in scope, ${proven.length} with a case, ${without.size} without, with a reason`,
  );
  return [
    ...(scope.length ? [] : [`${spec}: names no rules`]),
    ...scope
      .filter((rule) => !covered.has(rule) && !without.has(rule))
      .map((rule) => `${rule}: in the scope of ${spec}, but it has no case, and the spec does not say why`),
    ...[...without]
      .filter((rule) => covered.has(rule) || !rules.has(rule))
      .map(
        (rule) =>
          `${spec}: ${rule} is listed as having no case, but ${rules.has(rule) ? 'it has one' : 'it is not defined'}`,
      ),
  ];
}

const isSyntax = (rule: string) =>
  SYNTAX_GROUPS.has(groupOf(rule)) || (groupOf(rule) === 'EXP' && numberOf(rule) <= LAST_SYNTAX_EXPRESSION);

/** The line of a spec that names its rules: `EXP-013` to `050`. */
function namedRules(text: string, rules: Set<string>): string[] {
  const line = /^\*\*Rules:\*\*.*$/m.exec(text)?.[0] ?? '';
  return [...line.matchAll(/`([A-Z]{3})-(\d+)`(?: to `(\d+)`)?/g)].flatMap(([, group, first, last = first]) =>
    [...rules].filter(
      (rule) => groupOf(rule) === group && numberOf(rule) >= Number(first) && numberOf(rule) <= Number(last),
    ),
  );
}

function rulesWithoutCase(text: string): Set<string> {
  const [, behindHeading = ''] = text.split(/^## Rules (?:that wait|without a case)$/m);
  return new Set(rulesInTable(behindHeading.split('\n## ')[0]));
}
