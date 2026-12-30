import { reportedProblems, ruleCodes, usualSeverity } from '../checks/problem-list.ts';
import { ENCODINGS, type RuleFile, isNumberRange, isVersionTag } from './rule-file.ts';

/** The settings `cal.*`, where anything may stand. */
export interface WrittenProject {
  encoding?: unknown;
  completeWorkspace?: unknown;
  numberRanges?: unknown;
  tests?: { numberRanges?: unknown; versionTags?: unknown };
}

/**
 * The text of a new rule file (F-RUL-3): what is set now, and every rule with what it finds. It says what counts without it as well, so
 * that nobody has to look up the names.
 */
export function newRuleFile(written: WrittenProject): string {
  const { encoding, completeWorkspace, numberRanges, tests } = projectOf(written);
  const rules = ruleCodes.map(
    (code) =>
      `    // ${reportedProblems[code].finds} (${reportedProblems[code].rule})\n    "${code}": "${usualSeverity(code)}"`,
  );
  return `// Code rules of this project, for the editor and the build server. Every rule is on unless this file says otherwise:
//   "commit-in-loop": "off"
//   "commit-in-loop": { "severity": "error", "objectTypes": ["Codeunit"], "numberRanges": ["50000..59999"] }
{
  // The numbers of your own objects and fields, such as "50000..99999". Rules judge nothing else. Empty: everything is yours.
  "numberRanges": ${inJson(numberRanges)},
  // Your own test code, beside what is recognised anyway: some rules do not count there.
  "tests": { "numberRanges": ${inJson(tests?.numberRanges)}, "versionTags": ${inJson(tests?.versionTags)} },
  // The code page of the exports. "auto" tells Unicode, 850 and 1252 apart.
  "encoding": ${inJson(encoding)},
  // true: every object of the database is in this folder, so one that is not here is missing.
  "completeWorkspace": ${inJson(completeWorkspace)},
  "rules": {
${rules.join(',\n')}
  }
}
`;
}

/** Without what cannot be read, which counts for nothing now either. */
function projectOf({ encoding, completeWorkspace, numberRanges, tests }: WrittenProject): Omit<RuleFile, 'rules'> {
  return {
    encoding: ENCODINGS.find((known) => known === encoding) ?? 'auto',
    completeWorkspace: completeWorkspace === true,
    numberRanges: textsIn(numberRanges, isNumberRange),
    tests: {
      numberRanges: textsIn(tests?.numberRanges, isNumberRange),
      versionTags: textsIn(tests?.versionTags, isVersionTag),
    },
  };
}

function textsIn(written: unknown, accepts: (text: string) => boolean): string[] {
  const entries: unknown[] = Array.isArray(written) ? written : [];
  return entries.filter((entry) => typeof entry === 'string').filter(accepts);
}

const inJson = (value: unknown) => JSON.stringify(value).replaceAll(',', ', ');
