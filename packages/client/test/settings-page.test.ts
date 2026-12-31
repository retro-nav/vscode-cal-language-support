import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

interface SettingsGroup {
  properties: Record<string, { default: unknown }>;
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
