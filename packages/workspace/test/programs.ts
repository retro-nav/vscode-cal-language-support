// The programs that run in threads, as they are in the sources.
import { resolve } from 'node:path';

export const WORKER = resolve('packages/workspace/src/reading/worker.ts');
export const SEEKER = resolve('packages/workspace/src/search/seeker.ts');
export const CHECKER = resolve('packages/workspace/src/checking/checker.ts');
