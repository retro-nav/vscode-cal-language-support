import { expect, test } from 'vitest';
import { versionAt, withVersion } from '../../../tools/build/version.ts';

test.each([
  ['2026-12-31T15:42:59Z', '2026.1231.1542'],
  ['2027-01-05T09:07:00Z', '2027.105.907'],
  ['2027-10-01T00:05:00Z', '2027.1001.5'],
  ['2027-10-01T00:00:00Z', '2027.1001.0'],
  ['2027-01-01T01:30:00+02:00', '2026.1231.2330'],
])('a release at %s has the version %s', (time, version) => {
  expect(versionAt(new Date(time))).toBe(version);
});

test('only the version of the package itself changes', () => {
  const manifest = '{ "name": "a", "version": "0.1.0", "dependencies": { "b": "0.1.0" } }';
  expect(withVersion(manifest, '2027.105.907')).toBe(
    '{ "name": "a", "version": "2027.105.907", "dependencies": { "b": "0.1.0" } }',
  );
});

test.each(['2026.12.31.1542', '2027.0105.907', '2027.105.0907', 'v2027.105.907', ''])('refuses %j', (version) => {
  expect(() => withVersion('{ "version": "0.1.0" }', version)).toThrow('is no version');
});

test('refuses a manifest without a version', () => {
  expect(() => withVersion('{}', '2027.105.907')).toThrow('has no version');
});
