// Bundles client and server into packages/client/dist, cal-check into dist/cal-check, and copies what each must contain.
import { copyFileSync, rmSync, writeFileSync } from 'node:fs';
import { type Metafile, build } from 'esbuild';
import { bundledPackages, noticesOf } from './third-party.ts';

const out = 'packages/client/dist';
/** What goes into the image of `cal-check`. */
const checkOut = 'dist/cal-check';
for (const folder of [out, checkOut]) {
  rmSync(folder, { recursive: true, force: true });
}
const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  minify: true,
  legalComments: 'none',
  metafile: true,
  logLevel: 'warning',
} as const;
const [extension, server, worker, seeker, checker, check] = await Promise.all([
  build({
    ...common,
    entryPoints: ['packages/client/src/extension.ts'],
    outfile: `${out}/extension.js`,
    external: ['vscode'],
  }),
  build({ ...common, entryPoints: ['packages/server/src/main.ts'], outfile: `${out}/server.js` }),
  build({ ...common, entryPoints: ['packages/workspace/src/reading/worker.ts'], outfile: `${out}/worker.js` }),
  build({ ...common, entryPoints: ['packages/workspace/src/search/seeker.ts'], outfile: `${out}/seeker.js` }),
  build({ ...common, entryPoints: ['packages/workspace/src/checking/checker.ts'], outfile: `${out}/checker.js` }),
  build({
    ...common,
    entryPoints: ['packages/check/src/main.ts'],
    outfile: `${checkOut}/cal-check.js`,
    banner: { js: '#!/usr/bin/env node' },
  }),
]);
copyFileSync('LICENSE', 'packages/client/LICENSE');
const noticesFor = (bundles: { metafile: Metafile }[]) =>
  noticesOf(bundledPackages(bundles.map(({ metafile }) => metafile)));
writeFileSync('packages/client/THIRD-PARTY-NOTICES.txt', noticesFor([extension, server, worker, seeker, checker]));
for (const program of ['worker.js', 'checker.js']) {
  copyFileSync(`${out}/${program}`, `${checkOut}/${program}`);
}
copyFileSync('LICENSE', `${checkOut}/LICENSE`);
writeFileSync(`${checkOut}/THIRD-PARTY-NOTICES.txt`, noticesFor([check, worker, checker]));
copyFileSync('packages/check/Dockerfile', `${checkOut}/Dockerfile`);
