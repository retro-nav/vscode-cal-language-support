// Puts the notes of a release together from the merged pull requests (docs/releasing.md). Without any there is no release.
import { readFileSync } from 'node:fs';

export interface PullRequest {
  number: number;
  body: string;
  mergeCommit: { oid: string } | null;
}

const INSTALL = `## Install

- **Extension:** download the \`.vsix\` below, and choose **Extensions: Install from VSIX…** in VS Code.
- **Build server:** use the image \`ghcr.io/retro-nav/cal-check\` with this version.`;

/** The text under the heading *What is new*, up to the next heading of its level; empty when there is none. */
export function whatIsNew(body: string): string {
  const text = body.replaceAll('\r\n', '\n').replace(/<!--[\s\S]*?-->/g, '');
  const [, section = ''] = /^## What is new[ \t]*\n([\s\S]*?)(?=^## |$(?![\s\S]))/m.exec(`${text}\n`) ?? [];
  return section.trim();
}

/** `commits` are those since the last release, the newest first. */
export function releaseNotes(pulls: PullRequest[], commits: string[]): string {
  const byCommit = new Map(pulls.map((pull) => [pull.mergeCommit?.oid, pull]));
  const news = commits.flatMap((commit) => {
    const pull = byCommit.get(commit);
    const text = pull ? whatIsNew(pull.body) : '';
    return pull && text ? [`${text}\n\n*Details: #${pull.number}*`] : [];
  });
  return news.length > 0 ? ['## What is new', ...news, INSTALL].join('\n\n') : '';
}

if (import.meta.main) {
  const pulls = JSON.parse(readFileSync('dist/pulls.json', 'utf8')) as PullRequest[];
  console.log(releaseNotes(pulls, readFileSync('dist/commits.txt', 'utf8').split('\n')));
}
