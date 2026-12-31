import {
  type CountsByFile,
  type Search,
  type SearchedIndex,
  type UsesInFile,
  type WorkControl,
  findUsesInFiles,
} from '@cal/workspace';
import type { Workbench } from '../session/workbench.ts';

interface FoundUses {
  uses: UsesInFile[];
  counts: CountsByFile;
  /** So many files could not be searched. The log says why. */
  failed: number;
}

/** A reason may name its file, and a folder that is away has many. */
const MOST_REASONS = 20;

/** Looks for uses in threads of their own. */
export async function searchFiles(
  { connection, programs }: Workbench,
  index: SearchedIndex,
  search: Search,
  control: WorkControl,
): Promise<FoundUses> {
  const { failed, ...found } = await findUsesInFiles(index, programs.seeker, search, control);
  const byReason = Map.groupBy(failed, ([, reason]) => reason);
  for (const [reason, [[file], ...others]] of [...byReason].slice(0, MOST_REASONS)) {
    connection.console.warn(`Not searched: ${file}${others.length ? ` and ${others.length} more` : ''}: ${reason}`);
  }
  if (byReason.size > MOST_REASONS) {
    connection.console.warn(`Not searched: more files, for ${byReason.size - MOST_REASONS} other reasons`);
  }
  return { ...found, failed: failed.size };
}
