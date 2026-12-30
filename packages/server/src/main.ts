import { dirname, join } from 'node:path';
import { ProposedFeatures, createConnection } from 'vscode-languageserver/node';
import { serve } from './serve.ts';

const folder = dirname(process.argv[1]);
serve(createConnection(ProposedFeatures.all), {
  worker: join(folder, 'worker.js'),
  seeker: join(folder, 'seeker.js'),
  checker: join(folder, 'checker.js'),
});
