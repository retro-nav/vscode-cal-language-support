// Looks for uses of one thing, in a thread of its own. It binds names with the same code as the editor's thread (Q-COR-5), and asks that thread
// only for the declarations of other objects.
import {
  type Binding,
  CalDocument,
  Lines,
  Meanings,
  Routines,
  SyntaxKind,
  covers,
  childrenOf,
  foldCase,
  identity,
  unproven,
} from '@cal/core';
import { DECLARED, IN_ATTRIBUTE, IN_EVENT_HANDLER, REPEATED, TEMPORARY, UNPROVEN, WRITTEN } from './use-flags.ts';
import type { RemoteWorkspace } from '../jobs/remote-workspace.ts';
import { type FileJob, type TextOfFile, serveJobs } from '../jobs/thread-jobs.ts';

export interface Seek extends FileJob {
  /** What is looked for, or several things; without it, every place that spells one of the words, with what it means there. */
  identity?: string | string[];
  words: string[];
  /** A text without this number holds nothing: whoever has a record names its table by number. */
  number?: number;
  /** Only numbers are wanted, without declarations. */
  counts?: true;
  /** The line of source is wanted too. */
  rows?: boolean;
}
/** Line, column and length of each use, and how it is used there (`use-flags.ts`). */
export interface Uses {
  file: string;
  places: [line: number, column: number, length: number, how: number, word?: string, row?: string, means?: string][];
  /** The text has syntax errors, and the first of the words; so there may be more places. Only said where every place is asked for. */
  isDamaged?: boolean;
  /** By identity, where only numbers are asked for. */
  counts?: Record<string, number>;
}
type Place = Uses['places'][number];
const MAX_ROW = 200;

/** Binding names is slow, so most texts are ruled out by their letters. */
function mayHoldUses(text: string, { words, number }: Seek): boolean {
  const folded = foldCase(text);
  return (
    words.some((word) => folded.includes(word)) &&
    (number === undefined || new RegExp(`(?<!\\d)${number}(?!\\d)`).test(text))
  );
}

function bindingsIn(doc: CalDocument, { identity: asked, words }: Seek, workspace: RemoteWorkspace) {
  const wanted = Array.isArray(asked) ? new Set(asked) : asked;
  return workspace.complete((): Binding[] => {
    const meanings = new Meanings(doc, workspace);
    return [...(wanted === undefined ? meanings.spelled(words) : meanings.uses(wanted, words))].flat();
  });
}

function howUsed(binding: Binding): number {
  const { declares, writes, temporary, repeats } = binding;
  const role = writes ? WRITTEN : 0;
  return (
    (declares ? DECLARED : role) +
    (temporary ? TEMPORARY : 0) +
    (repeats ? REPEATED : 0) +
    (unproven(binding) ? UNPROVEN : 0)
  );
}

function whereUsed(routines: Routines, { start }: Binding): number {
  const place = routines.around(start)?.place;
  if (!place) {
    return 0;
  }
  const isInAttribute = [...childrenOf(place)].some(
    (child) => child.node.kind === SyntaxKind.Attribute && covers(child, start),
  );
  return (isInAttribute ? IN_ATTRIBUTE : 0) + (place.node.kind === SyntaxKind.EventHandler ? IN_EVENT_HANDLER : 0);
}

/** Its identity, or else why it has none: `unknown`, `no member`. */
const meaningOf = (binding: Binding): string => {
  const known = identity(binding);
  return typeof known === 'string' ? known : binding.meaning.is;
};

function rowAt(text: string, lines: Lines, line: number): string {
  const end = line + 1 < lines.count ? lines.start(line + 1) : undefined;
  return text.slice(lines.start(line), end).trim().slice(0, MAX_ROW);
}

function countByIdentity(bindings: Binding[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const binding of bindings) {
    if (!binding.declares) {
      const key = meaningOf(binding);
      counts[key] = (counts[key] ?? 0) + 1;
    }
  }
  return counts;
}

function addCounts(all: Record<string, number>, more: Record<string, number> = {}) {
  for (const [key, count] of Object.entries(more)) {
    all[key] = (all[key] ?? 0) + count;
  }
}

async function usesIn(
  { text, line: firstLine }: TextOfFile,
  job: Seek,
  workspace: RemoteWorkspace,
): Promise<Omit<Uses, 'file'>> {
  if (!mayHoldUses(text, job)) {
    return { places: [] };
  }
  const doc = new CalDocument(text);
  const bindings = await bindingsIn(doc, job, workspace);
  if (job.counts) {
    return { places: [], counts: countByIdentity(bindings) };
  }
  const lines = new Lines(text);
  const routines = job.rows ? new Routines(doc) : undefined;
  const places = bindings.map((binding) => {
    const { start, end } = binding;
    const { line, character } = lines.position(start);
    const how = howUsed(binding) + (routines ? whereUsed(routines, binding) : 0);
    const place: Place = [firstLine + line, character, end - start, how];
    if (Array.isArray(job.identity)) {
      place.push(text.slice(start, end), undefined, meaningOf(binding));
    } else if (job.rows) {
      place.push(text.slice(start, end), rowAt(text, lines, line));
    } else if (job.identity === undefined) {
      place.push(text.slice(start, end), undefined, meaningOf(binding));
    }
    return place;
  });
  const isDamaged = job.identity === undefined && doc.root.hasProblem && foldCase(text).includes(job.words[0]);
  return { places, isDamaged };
}

serveJobs<Seek, Uses>(async (file, texts, job, workspace) => {
  const found: Uses = { file, places: [], isDamaged: false };
  const counts: Record<string, number> = {};
  for (const text of texts) {
    const { places, isDamaged, counts: more } = await usesIn(text, job, workspace);
    found.isDamaged ||= isDamaged === true;
    addCounts(counts, more);
    for (const place of places) {
      found.places.push(place);
    }
  }
  if (job.counts) {
    return { ...found, counts };
  }
  return found.places.length || found.isDamaged ? found : undefined;
});
