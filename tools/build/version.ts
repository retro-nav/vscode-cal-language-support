// Gives the extension and cal-check the version of a release: `version.ts` for now, `version.ts 2026.1231.1542` for one that exists.
import { readFileSync, writeFileSync } from 'node:fs';

const MANIFESTS = ['packages/client/package.json', 'packages/check/package.json'];
const NUMBER = '(0|[1-9]\\d*)';
const VERSION = new RegExp(`^\\d{4}\\.${NUMBER}\\.${NUMBER}$`);

/** `yyyy.mmdd.hhmm` in UTC, without leading zeros, because the Marketplace takes three plain numbers. */
export function versionAt(time: Date): string {
  const day = (time.getUTCMonth() + 1) * 100 + time.getUTCDate();
  const minute = time.getUTCHours() * 100 + time.getUTCMinutes();
  return `${time.getUTCFullYear()}.${day}.${minute}`;
}

export function withVersion(manifest: string, version: string): string {
  if (!VERSION.test(version)) {
    throw new Error(`'${version}' is no version such as 2026.1231.1542`);
  }
  const changed = manifest.replace(/"version": "[^"]*"/, `"version": "${version}"`);
  if (!changed.includes(`"version": "${version}"`)) {
    throw new Error('the manifest has no version');
  }
  return changed;
}

if (import.meta.main) {
  const version = process.argv[2] ?? versionAt(new Date());
  for (const path of MANIFESTS) {
    writeFileSync(path, withVersion(readFileSync(path, 'utf8'), version));
  }
  console.log(version);
}
