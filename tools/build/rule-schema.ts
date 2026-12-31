// Writes the schema with which VS Code completes and explains `cal-rules.json`. It accepts everything on purpose: what is wrong, the
// language server marks, with the same code as the build server. Broken JSON and doubled names VS Code marks by itself, with or without a schema.
import { writeFileSync } from 'node:fs';
import { ENCODINGS, type RuleFile } from '../../packages/core/src/features/rules/rule-file.ts';
import {
  familyNames,
  familyOf,
  reportedProblems,
  ruleCodes,
  ruleFamilies,
  usualLimit,
  usualSeverity,
} from '../../packages/core/src/index.ts';
import { OBJECT_TYPES } from '../../packages/core/src/declarations/object-declaration.ts';
import { SEVERITIES } from '../../packages/core/src/features/rules/code-rules.ts';

const offered = (values: readonly string[], description?: string) => ({
  ...(description && { markdownDescription: description }),
  anyOf: [{ enum: values }, {}],
});
const listOf = (item: object, description: string) => ({ markdownDescription: description, items: item });

const numberRanges = (description: string) =>
  listOf({ defaultSnippets: [{ body: '${1:50000}..${2:99999}' }] }, description);
const versionTags = 'Tags in `Version List` that mark your own test code. The tag `Test` is recognised anyway.';

const limits = {
  severity: offered(SEVERITIES, 'How serious a finding is.'),
  objectTypes: listOf(offered(OBJECT_TYPES), 'The rule counts only in objects of these types.'),
  numberRanges: numberRanges(
    'The rule counts only in objects and fields with these numbers, such as `"50000..59999"`.',
  ),
};

const limit = { markdownDescription: 'More than this is found: a whole number from 1 on.' };
const settingOf = (markdownDescription: string, properties: object = limits) => ({
  markdownDescription,
  anyOf: [{ enum: ['off', ...SEVERITIES] }, { type: 'object', properties }, {}],
});

const schema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  title: 'C/AL code rules',
  description: 'Every rule is on unless this file says otherwise.',
  properties: {
    files: {
      markdownDescription:
        'Where the C/AL files are, from the folder of this file on: `"Objects"` means all that is in it, `"Objects/*.cal"` only the files of that folder, `"Objects/**/*.cal"` those of its subfolders too. Without this, every folder is searched for `.cal`, `.txt` and `.nav`.',
      defaultSnippets: [{ body: ['${1:Objects}/**/*.cal'] }],
      items: { defaultSnippets: [{ body: '${1:Objects}/**/*.cal' }] },
    },
    numberRanges: numberRanges(
      'The numbers of your own objects and fields, such as `"50000..99999"`. Rules judge nothing else. Empty: everything is yours.',
    ),
    tests: {
      description: 'Your own test code, beside what is recognised anyway. Some rules do not count there.',
      properties: {
        numberRanges: numberRanges('The numbers of your own test code, such as `"90000..90999"`.'),
        versionTags: listOf({}, versionTags),
      },
    },
    encoding: offered(ENCODINGS, 'The code page of the exports. `auto` tells Unicode, 850 and 1252 apart.'),
    completeWorkspace: offered(
      [],
      'Every object of the database is in this folder, so hover says of others that they do not exist.',
    ),
    languages: listOf(
      { defaultSnippets: [{ body: '${1:ENU}' }] },
      'Languages that every text and caption should have, such as `["ENU", "DEU"]`. Without this, no translation is missed.',
    ),
    rules: {
      description: 'What is different from the usual, rule by rule.',
      properties: Object.fromEntries([
        ...familyNames.map((family) => [
          family,
          settingOf(`${ruleFamilies[family]}. What a rule says for itself counts before this.`),
        ]),
        ...ruleCodes.map((code) => [
          code,
          settingOf(
            `Finds ${reportedProblems[code].finds} (${familyOf(code)}, ${reportedProblems[code].rule}). Usually: \`${usualSeverity(code)}\`.`,
            usualLimit(code) === undefined ? limits : { ...limits, limit },
          ),
        ]),
      ]),
    },
  } satisfies Record<keyof RuleFile, object>,
};
writeFileSync('packages/client/schemas/cal-rules.schema.json', `${JSON.stringify(schema, null, 2)}\n`);
