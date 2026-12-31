// With the schema an editor completes and explains `cal-rules.yaml`. It must know what the server knows, and judge nothing itself.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import {
  familyNames,
  familyOf,
  isNormalInTests,
  projectSettings,
  readRuleFile,
  reportedProblems,
  ruleCodes,
  usualSeverity,
} from '@cal/core';

const readJson = (name: string) => JSON.parse(readFileSync(`packages/client/${name}`, 'utf8'));
const schema = readJson('schemas/cal-rules.schema.json');

test('E3: the schema offers every rule and every setting of the rule file', () => {
  expect(Object.keys(schema.properties.rules.properties)).toEqual([...familyNames, ...ruleCodes]);
  for (const code of ruleCodes) {
    const { markdownDescription } = schema.properties.rules.properties[code];
    expect(markdownDescription, 'run `generate`').toContain(reportedProblems[code].finds);
    expect(markdownDescription, 'run `generate`').toContain(usualSeverity(code));
  }
  const listed = projectSettings('{}');
  const names = 'settings' in listed ? listed.settings.map(({ path }) => path[0]) : [];
  expect([...new Set(names)].sort()).toEqual(Object.keys(schema.properties).sort());
});

test.each(['README.md', 'packages/client/README.md'])(
  'E3: %s shows a rule file that can be read, and every setting',
  (readme) => {
    const text = readFileSync(readme, 'utf8');
    const [, example = ''] = /```yaml\n(files:.*?)```/s.exec(text) ?? [];
    expect(readRuleFile(example)).toHaveProperty('file');
    for (const name of Object.keys(schema.properties)) {
      expect(text).toContain(`| \`${name}\` |`);
      expect(example, name).toMatch(new RegExp(`^${name}:`, 'm'));
    }
    const { rules, encoding } = schema.properties;
    const { properties: options } = rules.properties['complex-function'].anyOf[1];
    for (const name of [...Object.keys(options), ...familyNames]) {
      expect(text).toContain(`| \`${name}\` |`);
    }
    for (const value of [...encoding.anyOf[0].enum, ...options.objectTypes.items.anyOf[0].enum]) {
      expect(text).toContain(`\`${value}\``);
    }
    const silentInTests = text.split('\n').find((line) => line.startsWith('| `tests` |')) ?? '';
    for (const code of ruleCodes) {
      expect(silentInTests.includes(`\`${code}\``), code).toBe(isNormalInTests(code));
      const [, family = '', warnings = ''] =
        text
          .split('\n')
          .find((line) => line.includes(`[\`${code}\`](`))
          ?.split('|') ?? [];
      expect(family.trim(), code).toBe(`\`${familyOf(code)}\``);
      expect(warnings.includes(`[\`${code}\`]`), code).toBe(usualSeverity(code) === 'warning');
    }
  },
);

test('E3: a mistake is marked once, by the server: the schema refuses nothing', () => {
  const refusals = /"(?:additionalProperties|required|pattern|const|not|oneOf|minItems)"/;
  expect(JSON.stringify(schema)).not.toMatch(refusals);
  const choices = JSON.stringify(schema).match(/"anyOf":\[\{"enum":/g) ?? [];
  const lists = JSON.stringify(schema).match(/"enum":/g) ?? [];
  expect(choices).toHaveLength(lists.length);
});

test('F-RUL-10: each setting that the rule file has too says so, has the link that writes it there, and stands among those of the project', () => {
  const { configuration, commands } = readJson('package.json').contributes;
  const [project, ...others] = configuration;
  expect(commands).toContainEqual(expect.objectContaining({ command: 'cal.writeSettings' }));
  const listed = projectSettings('{}');
  const paths = 'settings' in listed ? listed.settings.map(({ path }) => `cal.${path.join('.')}`) : [];
  for (const [name, { markdownDescription }] of Object.entries<{ markdownDescription: string }>(project.properties)) {
    expect(paths).toContain(name);
    expect(markdownDescription, name).toContain('](command:cal.writeSettings)');
    expect(markdownDescription, name).toContain('a change here is written into it too');
  }
  for (const { properties } of others) {
    expect(Object.keys(properties).filter((name) => paths.includes(name))).toEqual([]);
  }
});

test('E3: the YAML extension of Red Hat uses it for the rule file', () => {
  const { contributes } = readJson('package.json');
  expect(contributes.yamlValidation).toEqual([{ fileMatch: 'cal-rules.yaml', url: './schemas/cal-rules.schema.json' }]);
});
