import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { ENCODINGS, aboutEncoding } from '@cal/core';

interface Choices {
  enum?: string[];
  enumDescriptions?: string[];
}
interface Setting extends Choices {
  default: unknown;
  markdownDescription: string;
  items?: Choices;
}
interface SettingsGroup {
  properties: Record<string, Setting>;
}

const manifest = JSON.parse(readFileSync('packages/client/package.json', 'utf8'));
const groups: SettingsGroup[] = manifest.contributes.configuration;

function shownDefault(value: unknown): string {
  if (typeof value === 'boolean') {
    return value ? 'on' : 'off';
  }
  return Array.isArray(value) ? 'empty' : `\`${value}\``;
}

test('docs/features.md lists every setting of the extension with its default', () => {
  const rows = readFileSync('docs/features.md', 'utf8').matchAll(/^\| `(cal\.[\w.]+)` \| (.+?) \|/gm);
  const settings = groups.flatMap(({ properties }) => Object.entries(properties));
  expect([...rows].map(([, name, usual]) => [name, usual])).toEqual(
    settings.map(([name, setting]) => [name, shownDefault(setting.default)]),
  );
});

test('every setting has an example, and every kind of problem says what it is', () => {
  const settings = groups.flatMap(({ properties }) => Object.entries(properties));
  for (const [name, { markdownDescription }] of settings) {
    expect(markdownDescription, name).toContain('\n\nExample: ');
  }
  const { items } = Object.fromEntries(settings)['cal.problems.off'];
  expect(items?.enumDescriptions).toHaveLength(items?.enum?.length ?? 0);
});

test('F-WSP-2, F-RUL-10: the settings page offers every code page that the rule file takes, with the same words', () => {
  const { enum: offered, enumDescriptions } = groups[0].properties['cal.encoding'];
  expect(offered).toEqual(ENCODINGS);
  expect(Object.keys(aboutEncoding)).toEqual(ENCODINGS);
  expect(enumDescriptions).toEqual(Object.values(aboutEncoding));
});
