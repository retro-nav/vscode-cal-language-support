// With the schema VS Code completes and explains `cal-rules.json`. It must know what the server knows, and judge nothing itself.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { familyNames, newRuleFile, readRuleFile, reportedProblems, ruleCodes, usualSeverity } from '@cal/core';

const readJson = (name: string) => JSON.parse(readFileSync(`packages/client/${name}`, 'utf8'));
const schema = readJson('schemas/cal-rules.schema.json');

test('E3: the schema offers every rule and every setting of a new rule file', () => {
  expect(Object.keys(schema.properties.rules.properties)).toEqual([...familyNames, ...ruleCodes]);
  for (const code of ruleCodes) {
    const { markdownDescription } = schema.properties.rules.properties[code];
    expect(markdownDescription, 'run `generate`').toContain(reportedProblems[code].finds);
    expect(markdownDescription, 'run `generate`').toContain(usualSeverity(code));
  }
  const result = readRuleFile(newRuleFile({}));
  expect(['files', 'languages', ...Object.keys('file' in result ? result.file : {})].sort()).toEqual(
    Object.keys(schema.properties).sort(),
  );
});

test('E3: a mistake is marked once, by the server: the schema refuses nothing', () => {
  const refusals = /"(?:additionalProperties|required|pattern|const|not|oneOf|minItems)"/;
  expect(JSON.stringify(schema)).not.toMatch(refusals);
  const choices = JSON.stringify(schema).match(/"anyOf":\[\{"enum":/g) ?? [];
  const lists = JSON.stringify(schema).match(/"enum":/g) ?? [];
  expect(choices).toHaveLength(lists.length);
});

test('E3: VS Code uses it for the rule file, which may hold comments', () => {
  const { contributes } = readJson('package.json');
  expect(contributes.jsonValidation).toEqual([{ fileMatch: 'cal-rules.json', url: './schemas/cal-rules.schema.json' }]);
  expect(contributes.languages).toContainEqual({ id: 'jsonc', filenames: ['cal-rules.json'] });
});
