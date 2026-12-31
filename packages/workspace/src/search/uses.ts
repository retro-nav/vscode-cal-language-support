import type { Workspace } from '@cal/core';
import type { FilesToWorkOn } from '../jobs/file-tasks.ts';
import { type WorkControl, workOnFiles } from '../jobs/file-work.ts';
import type { FileJob } from '../jobs/thread-jobs.ts';
import type { Seek, SentUses } from './seeker.ts';
import { DECLARED, IN_ATTRIBUTE, IN_EVENT_HANDLER, REPEATED, TEMPORARY, UNPROVEN } from './use-flags.ts';

export interface Search extends Omit<Seek, keyof FileJob> {
  /** The text of open documents, as it is at the beginning. */
  open: Map<string, string>;
  /** Only these files, and not the whole workspace. */
  only?: ReadonlySet<string>;
}
/** What a search asks the index. */
export type SearchedIndex = FilesToWorkOn & Pick<Workspace, 'object' | 'named'>;
/** A place that names the thing. */
export interface Use {
  line: number;
  character: number;
  length: number;
  declares: boolean;
  /** The record is temporary, so the database stays as it is. */
  isTemporary: boolean;
  /** The name is given here although its scope has it already (SEM-004). */
  isRepeated: boolean;
  /** Nobody has shown which of two things the name means (OQ-14). */
  isUnproven: boolean;
  /** Only said where rows are wanted, like the next. */
  isInAttribute: boolean;
  isInEventHandler: boolean;
  /** As it is written there. Only said where rows or meanings are wanted. */
  word?: string;
  /** The line of source, where it is wanted. */
  row?: string;
  /** What it means: said where the search is not for one thing alone. */
  means?: string;
}
export interface UsesInFile {
  file: string;
  /** From top to bottom. */
  uses: Use[];
  /** There may be more places than were found (see `SentUses`). */
  isDamaged: boolean;
}
/** How often each identity is used, by file. */
export type CountsByFile = Map<string, Map<string, number>>;
export interface SearchResult {
  uses: UsesInFile[];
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
  const { found, failed } = await workOnFiles<Seek, SentUses>({
    program,
    files: index,
    // Without `isDoubled`: of two objects with one number, the search takes the first, as the index does.
    objects: { object: (type, id) => index.object(type, id), named: (type, name) => index.named(type, name) },
    wanted: { open, only },
    order,
    control,
  });
  const uses = new Map<string, UsesInFile>();
  const counts: CountsByFile = new Map();
  for (const { item, firstLine } of found) {
    addCounts(counts, item);
    addUses(uses, item, firstLine);
  }
  for (const inFile of uses.values()) {
    inFile.uses.sort((a, b) => a.line - b.line || a.character - b.character);
  }
  return { uses: [...uses.values()], counts, failed };
}

/** A large file comes in several parts. */
function addUses(all: Map<string, UsesInFile>, { file, places, isDamaged }: SentUses, firstLine: number) {
  const known = all.get(file) ?? { file, uses: [], isDamaged: false };
  known.isDamaged ||= isDamaged === true;
  for (const place of places) {
    known.uses.push(toUse(place, firstLine));
  }
  all.set(file, known);
}

function toUse([line, character, length, flags, word, row, means]: SentUses['places'][number], firstLine: number): Use {
  return {
    line: firstLine + line,
    character,
    length,
    declares: (flags & DECLARED) !== 0,
    isTemporary: (flags & TEMPORARY) !== 0,
    isRepeated: (flags & REPEATED) !== 0,
    isUnproven: (flags & UNPROVEN) !== 0,
    isInAttribute: (flags & IN_ATTRIBUTE) !== 0,
    isInEventHandler: (flags & IN_EVENT_HANDLER) !== 0,
    word,
    row,
    means,
  };
}

function addCounts(all: CountsByFile, { file, counts = {} }: SentUses) {
  for (const [identity, count] of Object.entries(counts)) {
    const byFile = all.get(identity) ?? new Map<string, number>();
    byFile.set(file, (byFile.get(file) ?? 0) + count);
    all.set(identity, byFile);
  }
}
