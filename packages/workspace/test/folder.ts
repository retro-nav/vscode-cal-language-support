import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { normalized } from '../src/files/paths.ts';

/** Its path is written as the server writes paths. */
export const makeTemporaryFolder = () => normalized(realpathSync.native(mkdtempSync(join(tmpdir(), 'cal-'))));
/** Windows deletes no file that a thread still reads. */
export const removeFolder = (folder: string) =>
  rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
