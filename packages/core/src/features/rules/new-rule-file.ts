import { codeRules, ruleCodes, usualSeverity } from './code-rules.ts';
import { ENCODINGS, type ProjectFacts, type WrittenProject, isNumberRange, isVersionTag } from './rule-file.ts';

/**
 * The text of a new rule file (F-RUL-3): what is set now, and every rule with what it finds. It says what counts without it as well, so
 * that nobody has to look up the names.
 */
export function newRuleFile(written: WrittenProject): string {
  const { encoding, completeWorkspace, numberRanges, tests } = projectOf(written);
  const rules = ruleCodes.map(
    (code) => `    // ${codeRules[code].finds} (${codeRules[code].rule})\n    "${code}": "${usualSeverity(code)}"`,
  );
  return `// Code rules of this project, for the editor and the build server. Every rule is on unless this file says otherwise:
//   "commit-in-loop": "off"
//   "commit-in-loop": { "severity": "error", "objectTypes": ["Codeunit"], "numberRanges": ["50000..59999"] }
{
  // Where the C/AL files are. Without this, every folder is searched for .cal, .txt and .nav.
  // "files": ["Objects/**/*.cal"],
  // The numbers of your own objects and fields, such as "50000..99999". Rules judge nothing else. Empty: everything is yours.
  "numberRanges": ${inJson(numberRanges)},
  // Your own test code, beside what is recognised anyway: some rules do not count there.
  "tests": { "numberRanges": ${inJson(tests?.numberRanges)}, "versionTags": ${inJson(tests?.versionTags)} },
  // The code page of the exports. "auto" tells Unicode, 850 and 1252 apart.
  "encoding": ${inJson(encoding)},
  // true: every object of the database is in this folder, so one that is not here is missing.
  "completeWorkspace": ${inJson(completeWorkspace)},
  // Languages that every text and caption should have. Without this, no translation is missed.
  // "languages": ["ENU", "DEU"],
  "rules": {
${rules.join(',\n')}
  }
}
`;
}

/** Without what cannot be read, which counts for nothing now either. */
function projectOf({ encoding, completeWorkspace, numberRanges, tests }: WrittenProject): ProjectFacts {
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
