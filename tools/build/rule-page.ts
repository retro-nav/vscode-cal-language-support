// Writes `docs/rules.md`, the page about all code rules, from the table in the code and the examples (specs/007, H11).
import { writeFileSync } from 'node:fs';
import {
  type RuleCode,
  codeRules,
  familyNames,
  familyOf,
  isAboutProject,
  isNormalInTests,
  modelOf,
  ruleCodes,
  ruleFamilies,
  usualLimit,
  usualSeverity,
} from '../../packages/core/src/index.ts';
import { ruleExamples } from './rule-examples.ts';

export const RULE_PAGE = 'docs/rules.md';

const CODECOP = 'https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/developer/analyzers/codecop';
const ALCOPS = 'https://alcops.dev/docs/analyzers/';
const COPS: Record<string, string> = { LC: 'lintercop', PC: 'platformcop' };

/** `AA0139` has a page at Microsoft, `LC0090` one at ALCops. */
function linkTo(model: string): string {
  const cop = COPS[model.slice(0, 2)];
  const page = cop ? `${ALCOPS}${cop}/${model.toLowerCase()}/` : `${CODECOP}-${model.toLowerCase()}`;
  return `[${model}](${page})`;
}

const anchor = (family: string) => family.replace(':', '');
const block = (code: string) => `\`\`\`cal\n${code}\n\`\`\``;

function section(code: RuleCode): string {
  const { why, inCronus, before, after } = ruleExamples[code];
  const { rule, finds } = codeRules[code];
  const model = modelOf(code);
  const limit = usualLimit(code);
  const facts = [
    `**${usualSeverity(code)}**`,
    `[${rule}](language/${rule.startsWith('SEM') ? '10-compile-time-rules' : CHAPTERS[rule.slice(0, 3)]}.md)`,
    ...(model ? [`after ${linkTo(model)}`] : []),
    ...(limit ? [`limit ${limit}`] : []),
    ...(isNormalInTests(code) ? ['not in test code'] : []),
    ...(isAboutProject(code) ? ['only in a check of the whole project'] : []),
    `in CRONUS: ${inCronus}`,
  ];
  return `### ${code}\n\nFinds ${finds}.\n\n${facts.join(' · ')}\n\n${why}\n\n${block(before)}\n\nBetter:\n\n${block(after)}\n`;
}

const CHAPTERS: Record<string, string> = {
  FMT: '01-source-format',
  DCL: '06-declarations',
  RES: '09-name-resolution',
};

export function rulePage(): string {
  const families = familyNames.map((family) => {
    const codes = ruleCodes.filter((code) => familyOf(code) === family);
    return `## ${family}\n\n${ruleFamilies[family]}.\n\n${codes.map(section).join('\n')}`;
  });
  const contents = familyNames.map((family) => {
    const codes = ruleCodes.filter((code) => familyOf(code) === family);
    return `- [${family}](#${anchor(family)}): ${codes.map((code) => `[\`${code}\`](#${code})`).join(', ')}`;
  });
  return `# Code rules

<!-- Written by tools/build/rule-page.ts. Change that or the table of rules, and run \`generate\`. -->

They judge code that compiles. None of them counts before the project has a file \`cal-rules.json\`; with one, every rule is on unless the file says otherwise. [How to set them](features.md#code-rules-and-project-settings). *CRONUS* is Microsoft's own application, 55,587 functions: a rule that finds much there is a matter of style ([all numbers](language/10-compile-time-rules.md#how-often-microsoft-does-it)).

${contents.join('\n')}

${families.join('\n')}`;
}

if (import.meta.main) {
  writeFileSync(RULE_PAGE, rulePage());
}
