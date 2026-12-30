import {
  type CountsByFile,
  type Search,
  type SearchedIndex,
  type Uses,
  type WorkControl,
  findUsesInFiles,
} from '@cal/workspace';
import type { Session } from '../session/session.ts';

interface UsesInFiles {
  uses: Uses[];
  counts: CountsByFile;
  /** So many files could not be searched. The log says why. */
  failed: number;
}

/** Looks for uses in threads of their own. */
export async function searchFiles(
  { connection, programs }: Session,
  index: SearchedIndex,
  search: Search,
  control: WorkControl,
): Promise<UsesInFiles> {
  const { failed, ...found } = await findUsesInFiles(index, programs.seeker, search, control);
  const byReason = Map.groupBy(failed, ([, reason]) => reason);
  for (const [reason, [[file], ...others]] of byReason) {
    connection.console.warn(`Not searched: ${file}${others.length ? ` and ${others.length} more` : ''}: ${reason}`);
  }
  return { ...found, failed: failed.size };
}
