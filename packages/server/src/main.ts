import { dirname, join } from 'node:path';
import { ProposedFeatures, createConnection } from 'vscode-languageserver/node';
import { serve } from './serve.ts';

const folder = dirname(process.argv[1]);
serve(createConnection(ProposedFeatures.all), join(folder, 'worker.js'), join(folder, 'seeker.js'));
