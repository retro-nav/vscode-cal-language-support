import { dirname, join } from 'node:path';
import { type Connection, ProposedFeatures, createConnection } from 'vscode-languageserver/node';
import { registerCalls } from './handlers/calls.ts';
import { registerCompletion } from './handlers/completion.ts';
import { registerDocuments } from './handlers/documents.ts';
import { registerFixes } from './handlers/fixes.ts';
import { registerHover } from './handlers/hover.ts';
import { registerLenses } from './handlers/lenses.ts';
import { registerLifecycle } from './handlers/lifecycle.ts';
import { registerLooks } from './handlers/looks.ts';
import { registerNavigation } from './handlers/navigation.ts';
import { publishProblems } from './handlers/problems.ts';
import { registerRename } from './handlers/rename.ts';
import { registerSettings } from './handlers/settings.ts';
import { registerSignature } from './handlers/signature.ts';
import { registerState } from './handlers/state.ts';
import { registerStructure } from './handlers/structure.ts';
import { registerUses } from './handlers/uses.ts';
import { PATIENCE_MS } from './session/progress.ts';
import { Session } from './session/session.ts';

export function serve(connection: Connection, worker: string, seeker: string, patience = PATIENCE_MS) {
  const session = new Session(connection, { worker, seeker }, patience, publishProblems);
  registerLifecycle(session);
  registerSettings(session);
  registerDocuments(session);
  registerStructure(session);
  registerHover(session);
  registerCompletion(session);
  registerSignature(session);
  registerNavigation(session);
  registerUses(session);
  registerCalls(session);
  registerRename(session);
  registerFixes(session);
  registerLenses(session);
  registerLooks(session);
  registerState(session);
  connection.listen();
}

if (process.env.VITEST === undefined) {
  const folder = dirname(process.argv[1]);
  serve(createConnection(ProposedFeatures.all), join(folder, 'worker.js'), join(folder, 'seeker.js'));
}
