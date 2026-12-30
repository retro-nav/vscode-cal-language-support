import type { Workspace } from '@cal/core';
import type { Index } from '../index/workspace-index.ts';
import { type WorkControl, workOnFiles } from '../jobs/file-work.ts';
import type { FileJob } from '../jobs/thread-jobs.ts';
import type { Seek, Uses } from './seeker.ts';

export interface Search extends Omit<Seek, keyof FileJob> {
  /** The text of open documents, as it is at the beginning. */
  open: Map<string, string>;
  /** Only these files, and not the whole workspace. */
  only?: ReadonlySet<string>;
}
/** What a search asks the index. */
export type SearchedIndex = Pick<Index, 'paths' | 'size' | 'codePage'> & Pick<Workspace, 'object' | 'named'>;
/** How often each identity is used, by file. */
export type CountsByFile = Map<string, Map<string, number>>;
export interface SearchResult {
  uses: Uses[];
  /** Only of what the search was to count. */
  counts: CountsByFile;
  /** Files that could not be searched, and why. */
  failed: ReadonlyMap<string, string>;
}

/** Uses of one thing in all files of the workspace (RES-020). */
export async function findUsesInFiles(
  index: SearchedIndex,
  program: string,
  { open, only, ...order }: Search,
  control: WorkControl,
): Promise<SearchResult> {
  const { found, failed } = await workOnFiles<Seek, Uses>({
    program,
    files: index,
    // Without `isDoubled`: of two objects with one number, the search takes the first, as the index does.
    objects: { object: (type, id) => index.object(type, id), named: (type, name) => index.named(type, name) },
    wanted: { open, only },
    order,
    control,
  });
  const uses = new Map<string, Uses>();
  const counts: CountsByFile = new Map();
  for (const { item, firstLine } of found) {
    addCounts(counts, item);
    addUses(uses, item, firstLine);
  }
  return { uses: [...uses.values()], counts, failed };
}

/** A large file comes in several parts. */
function addUses(all: Map<string, Uses>, { file, places, isDamaged }: Uses, firstLine: number) {
  const known = all.get(file) ?? { file, places: [], isDamaged: false };
  known.isDamaged ||= isDamaged;
  for (const [line, ...rest] of places) {
    known.places.push([firstLine + line, ...rest]);
  }
  all.set(file, known);
}

function addCounts(all: CountsByFile, { file, counts = {} }: Uses) {
  for (const [identity, count] of Object.entries(counts)) {
    const byFile = all.get(identity) ?? new Map<string, number>();
    byFile.set(file, (byFile.get(file) ?? 0) + count);
    all.set(identity, byFile);
  }
}
