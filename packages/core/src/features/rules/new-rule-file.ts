import { type RuleCode, codeRules, familyOf, modelOf, ruleCodes, usualLimit, usualSeverity } from './code-rules.ts';
import { familyNames, ruleFamilies } from './rule-families.ts';
import { ENCODINGS, type ProjectFacts, type WrittenProject, isNumberRange, isVersionTag } from './rule-file.ts';

/**
 * The text of a new rule file (F-RUL-3): what is set now, and every rule with what it finds. It says what counts without it as well, so
 * that nobody has to look up the names.
 */
export function newRuleFile(written: WrittenProject): string {
  const { encoding, completeWorkspace, numberRanges, tests } = projectOf(written);
  const families = familyNames.map((family) => {
    const rules = ruleCodes.filter((code) => familyOf(code) === family).map(ruleLines);
    return `    // ---- ${family}. ${ruleFamilies[family]}\n${rules.join(',\n')}`;
  });
  return `// Code rules of this project, for the editor and the build server. Every rule is on unless this file says otherwise:
//   "commit-in-loop": "off"
//   "ms:design": "off" is a whole family, and what a rule says for itself counts before it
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
${families.join(',\n')}
  }
}
`;
}

function ruleLines(code: RuleCode): string {
  const { finds, rule } = codeRules[code];
  const limit = usualLimit(code);
  const severity = usualSeverity(code);
  const setting = limit === undefined ? severity : { severity, limit };
  return `    // ${finds} (${[rule, modelOf(code)].filter(Boolean).join(', ')})\n    "${code}": ${settingInJson(setting)}`;
}
const settingInJson = (setting: unknown) =>
  JSON.stringify(setting)
    .replaceAll(',', ', ')
    .replaceAll('":', '": ')
    .replace(/^\{(.*)\}$/, '{ $1 }');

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
