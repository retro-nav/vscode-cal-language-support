// Looks for uses of one thing, in a thread of its own. It binds names with the same code as the editor's thread (Q-COR-5), and asks that thread
// only for the declarations of other objects.
import {
  type Binding,
  CalDocument,
  Lines,
  Meanings,
  type ObjectDeclaration,
  Routines,
  type Section,
  SyntaxKind,
  type Workspace,
  covers,
  decode,
  childrenOf,
  detectEncoding,
  foldCase,
  identity,
  objectTexts,
  unproven,
} from '@cal/core';
import { DECLARED, IN_ATTRIBUTE, IN_EVENT_HANDLER, REPEATED, TEMPORARY, UNPROVEN, WRITTEN } from './use-flags.ts';
import { LARGE_FILE_BYTES, withFile } from '../workspace/disk.ts';
import { portToParent } from '../workspace/threads.ts';

export interface Seek {
  files: string[];
  /** Only the objects that begin here, in the one large file of this job. */
  section?: Section;
  /** Documents that are open: their text counts, and not the file. */
  texts?: Record<string, string>;
  encoding?: string;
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
/** `Table 18`, or `Table:Customer`. */
export type Key = string;
/** Line, column and length of each use, and how it is used there (`use-flags.ts`). */
export interface Uses {
  file: string;
  places: [line: number, column: number, length: number, how: number, word?: string, row?: string, means?: string][];
  /** The text has syntax errors, and the first of the words; so there may be more places. Only said where every place is asked for. */
  isDamaged?: boolean;
  /** By identity, where only numbers are asked for. */
  counts?: Record<string, number>;
}
export type FromSeeker =
  | { need: Key[] }
  | {
      uses?: Uses[];
      failed?: number;
      /** How many lines a section has; its places are counted from its beginning. */
      lines?: number;
      done: boolean;
    };
export type ToSeeker = { seek: Seek } | { known: [Key, ObjectDeclaration | null][] };

type Place = Uses['places'][number];
interface TextToSearch {
  text: string;
  /** The line of the file on which it begins. */
  line: number;
}

/** An object names others, those name others again; no code goes deeper than this. */
const MAX_ROUNDS = 12;
const MAX_ROW = 200;

const port = portToParent();

/** The objects that the other thread has told us of. What is asked and not known is noted, so that it can be fetched. */
class RemoteWorkspace implements Workspace {
  private readonly known = new Map<Key, ObjectDeclaration | null>();
  private missing = new Set<Key>();
  private wake = () => {};

  object(type: string, id: number) {
    return this.find(`${type} ${id}`);
  }
  named(type: string, name: string) {
    return this.find(`${type}:${foldCase(name)}`);
  }
  forgetMissing() {
    this.missing = new Set();
  }
  get isMissingSome() {
    return this.missing.size > 0;
  }
  fetchMissing(): Promise<void> {
    return new Promise((resolve) => {
      this.wake = resolve;
      port.postMessage({ need: [...this.missing] } satisfies FromSeeker);
    });
  }
  learn(objects: [Key, ObjectDeclaration | null][]) {
    for (const [key, object] of objects) {
      this.known.set(key, object);
    }
    this.wake();
  }
  private find(key: Key): ObjectDeclaration | undefined {
    const object = this.known.get(key);
    if (object === undefined) {
      this.missing.add(key);
    }
    return object ?? undefined;
  }
}
const workspace = new RemoteWorkspace();

/** Binding names is slow, so most texts are ruled out by their letters. */
function mayHoldUses(text: string, { words, number }: Seek): boolean {
  const folded = foldCase(text);
  return (
    words.some((word) => folded.includes(word)) &&
    (number === undefined || new RegExp(`(?<!\\d)${number}(?!\\d)`).test(text))
  );
}

async function bindingsIn(doc: CalDocument, { identity: asked, words }: Seek): Promise<Binding[]> {
  const wanted = Array.isArray(asked) ? new Set(asked) : asked;
  for (let round = 1; ; round++) {
    workspace.forgetMissing();
    const meanings = new Meanings(doc, workspace);
    const found = [...(wanted === undefined ? meanings.spelled(words) : meanings.uses(wanted, words))].flat();
    if (!workspace.isMissingSome || round >= MAX_ROUNDS) {
      return found;
    }
    await workspace.fetchMissing();
  }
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

async function usesIn({ text, line: firstLine }: TextToSearch, job: Seek): Promise<Omit<Uses, 'file'>> {
  if (!mayHoldUses(text, job)) {
    return { places: [] };
  }
  const doc = new CalDocument(text);
  const bindings = await bindingsIn(doc, job);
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

function textsOf(file: string, { texts, section, encoding }: Seek): Iterable<TextToSearch> {
  const open = texts?.[file];
  if (open !== undefined) {
    return [{ text: open, line: 0 }];
  }
  const read = withFile<TextToSearch>(file, (size, readBytes) => {
    if (size >= LARGE_FILE_BYTES || section) {
      return { later: objectTexts({ size, read: readBytes, configured: encoding }, { section }) };
    }
    const bytes = readBytes(0, size);
    return { now: [{ text: decode(bytes, detectEncoding(bytes, encoding).encoding), line: 0 }] };
  });
  return read ?? [];
}

async function usesInFile(file: string, job: Seek): Promise<Uses & { hasFailed: boolean }> {
  const found: Uses & { hasFailed: boolean } = { file, places: [], isDamaged: false, hasFailed: false };
  const counts: Record<string, number> = {};
  try {
    for (const text of textsOf(file, job)) {
      const { places, isDamaged, counts: more } = await usesIn(text, job);
      found.isDamaged ||= isDamaged === true;
      addCounts(counts, more);
      for (const place of places) {
        found.places.push(place);
      }
    }
  } catch (error) {
    found.hasFailed = (error as NodeJS.ErrnoException).code !== 'ENOENT';
  }
  return job.counts ? { ...found, counts } : found;
}

async function seek(job: Seek) {
  const all: Uses[] = [];
  let failed = 0;
  for (const file of job.files) {
    const { hasFailed, ...found } = await usesInFile(file, job);
    failed += Number(hasFailed);
    if (found.places.length || found.isDamaged || found.counts) {
      all.push(found);
    }
  }
  port.postMessage({ uses: all, failed, lines: job.section?.lines, done: true } satisfies FromSeeker);
}

port.on('message', (message: ToSeeker) => {
  if ('seek' in message) {
    void seek(message.seek);
  } else {
    workspace.learn(message.known);
  }
});
