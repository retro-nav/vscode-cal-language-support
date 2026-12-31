import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { releaseNotes, whatIsNew } from '../../../tools/build/release-notes.ts';

const pull = (number: number, body: string) => ({ number, body, mergeCommit: { oid: `commit${number}` } });

test('takes the section, also with the line ends of GitHub, and leaves the others', () => {
  expect(
    whatIsNew('Intro\r\n\r\n## What is new\r\n\r\nA rule.\r\n\r\n### Settings\r\n\r\nOne more.\r\n\r\n## Why\r\n\r\nX'),
  ).toBe('A rule.\n\n### Settings\n\nOne more.');
  expect(whatIsNew('## What is new\nThe last line')).toBe('The last line');
});

test('the template as it is, another description and none announce nothing', () => {
  expect(whatIsNew(readFileSync('.github/pull_request_template.md', 'utf8'))).toBe('');
  expect(whatIsNew('Repairs the build')).toBe('');
  expect(whatIsNew('')).toBe('');
});

test('a release announces all pull requests since the last one, the newest first', () => {
  const pulls = [
    pull(1, '## What is new\nOld'),
    pull(2, '## What is new\nTwo'),
    pull(3, 'Docs'),
    pull(4, '## What is new\nFour'),
  ];
  const notes = releaseNotes(pulls, ['commit4', 'commit3', 'other', 'commit2', '']);
  expect(notes).toMatch(/^## What is new\n\nFour\n\n\*Details: #4\*\n\nTwo\n\n\*Details: #2\*\n\n## Install\n/);
  expect(notes).not.toContain('Old');
});

test('without anything new there are no notes, and so no release', () => {
  expect(
    releaseNotes([pull(3, 'Docs'), { ...pull(5, '## What is new\nLost'), mergeCommit: null }], ['commit3', '']),
  ).toBe('');
});
