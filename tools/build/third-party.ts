// The licences of the packages inside of our bundles: each asks that its text goes along with its code (ADR 0005).
import { readFileSync, readdirSync } from 'node:fs';
import type { Metafile } from 'esbuild';

/** Compatible with ours, as ADR 0005 lists them. */
const ACCEPTED = new Set([
  'MIT',
  'ISC',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'Apache-2.0',
  'MPL-2.0',
  'LGPL-2.1-or-later',
  'LGPL-3.0-or-later',
  'BlueOak-1.0.0',
]);
const PACKAGE_FOLDER = /^(?:.*\/)?node_modules\/(?:@[^/]+\/)?[^/]+(?=\/)/;
const LICENCE_FILE = /^(?:licen[sc]e|copying)(?:\.(?:md|txt))?$/i;
const NOTICE_FILE = /^(?:notice|third-?party-?notices)(?:\.(?:md|txt))?$/i;

/** Folders of the packages of which code is in a bundle. */
export function bundledPackages(bundles: Pick<Metafile, 'outputs'>[]): string[] {
  const files = bundles.flatMap(({ outputs }) =>
    Object.values(outputs).flatMap(({ inputs }) =>
      Object.entries(inputs).flatMap(([file, { bytesInOutput }]) => (bytesInOutput > 0 ? [file] : [])),
    ),
  );
  return [...new Set(files.flatMap((file) => PACKAGE_FOLDER.exec(file)?.[0] ?? []))].sort();
}

export function noticesOf(folders: string[]): string {
  const head = 'This software contains the following packages. Each stays under its own licence.\n';
  return [head, ...folders.map(noticeOf)].join(`\n${'-'.repeat(80)}\n\n`);
}

function noticeOf(folder: string): string {
  const { name, version, license } = JSON.parse(readFileSync(`${folder}/package.json`, 'utf8')) as {
    name: string;
    version: string;
    license?: string;
  };
  if (!license || !ACCEPTED.has(license)) {
    throw new Error(`${name} has the licence ${license ?? '(none)'}, which ADR 0005 does not accept`);
  }
  const files = readdirSync(folder);
  const licence = files.find((file) => LICENCE_FILE.test(file));
  if (!licence) {
    throw new Error(`${name} has no licence text`);
  }
  const texts = [licence, ...files.filter((file) => NOTICE_FILE.test(file))].map((file) =>
    readFileSync(`${folder}/${file}`, 'utf8').replace(/\r\n/g, '\n').trim(),
  );
  return `${name} ${version} (${license})\n\n${texts.join('\n\n')}\n`;
}
