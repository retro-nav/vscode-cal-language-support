// Bundles client and server into packages/client/dist and copies what the package must contain.
import { copyFileSync, rmSync } from 'node:fs';
import { build } from 'esbuild';

const out = 'packages/client/dist';
rmSync(out, { recursive: true, force: true });
const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  minify: true,
  legalComments: 'none',
  logLevel: 'warning',
} as const;
await Promise.all([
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
]);
copyFileSync('LICENSE', 'packages/client/LICENSE');
