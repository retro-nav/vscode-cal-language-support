// Looks for uses of one thing, in a thread of its own. It binds names with the same code as the editor's thread (Q-COR-5), and asks that thread
// only for the declarations of other objects.
import { parentPort } from 'node:worker_threads';
import {
  CalDocument,
  Lines,
  Meanings,
  type ObjectDeclaration,
  type Section,
  type Workspace,
  decode,
  detectEncoding,
  fold,
  largeTexts,
} from '@cal/core';
import { LARGE, withFile } from './disk.ts';

export interface Seek {
  files: string[] /** Only the objects that begin here, in the one large file of this job. */;
  section?: Section /** Documents that are open: their text counts, and not the file. */;
  texts?: Record<string, string>;
  encoding?: string;
  identity: string;
  words: string[] /** A text without this number holds nothing: whoever has a record names its table by number. */;
  number?: number /** The line of source is wanted too. */;
  rows?: boolean;
}
/** `Table 18`, or `Table:Customer`. */
export type Key = string;
/** Line, column and length of each use, and whether the thing is declared (1), gets a value (2) or is a temporary record (4) there. */
export interface Uses {
  file: string;
  places: [line: number, column: number, length: number, how: number, word?: string, row?: string][];
}
export type FromSeeker =
  | { need: Key[] }
  | {
      uses?: Uses[];
      failed?: number /** How many lines a section has; its places are counted from its beginning. */;
      lines?: number;
      done: boolean;
    };

/** An object names others, those name others again; no code goes deeper than this. */
const ROUNDS = 12;
const ROW = 200;
const port = parentPort!;
const known = new Map<Key, ObjectDeclaration | null>();
let missing = new Set<Key>();
let answered = () => {};
const find = (key: Key) => {
  const o = known.get(key);
  if (o === undefined) {
    missing.add(key);
  }
  return o ?? undefined;
};
const workspace: Workspace = {
  object: (type, id) => find(`${type} ${id}`),
  named: (type, name) => find(`${type}:${fold(name)}`),
};

async function look(text: string, line: number, { identity, words, number, rows }: Seek, uses: Uses) {
  const all = fold(text);
  if (
    !words.some((w) => all.includes(w)) ||
    (number !== undefined && !new RegExp(`(?<!\\d)${number}(?!\\d)`).test(text))
  ) {
    return;
  }
  const doc = new CalDocument(text);
  const lines = new Lines(text);
  for (let round = 1; ; round++) {
    missing = new Set();
    const found = [...new Meanings(doc, workspace).uses(identity, words)].flat();
    if (missing.size && round < ROUNDS) {
      await new Promise<void>((next) => {
        answered = next;
        port.postMessage({ need: [...missing] } satisfies FromSeeker);
      });
      continue;
    }
    for (const b of found) {
      const p = lines.position(b.start);
      const place: Uses['places'][number] = [
        line + p.line,
        p.character,
        b.end - b.start,
        (b.declares ? 1 : b.writes ? 2 : 0) + (b.temporary ? 4 : 0),
      ];
      if (rows) {
        place.push(
          text.slice(b.start, b.end),
          text
            .slice(lines.start(p.line), p.line + 1 < lines.count ? lines.start(p.line + 1) : undefined)
            .trim()
            .slice(0, ROW),
        );
      }
      uses.places.push(place);
    }
    return;
  }
}
async function seek(job: Seek) {
  const all: Uses[] = [];
  let failed = 0;
  for (const file of job.files) {
    const uses: Uses = { file, places: [] };
    try {
      const open = job.texts?.[file];
      const texts =
        open !== undefined
          ? [{ text: open, line: 0 }]
          : withFile<{ text: string; line: number }>(file, (size, read) => {
              if (size >= LARGE || job.section) {
                return { later: largeTexts(size, read, job.encoding, undefined, job.section) };
              }
              const bytes = read(0, size);
              return { now: [{ text: decode(bytes, detectEncoding(bytes, job.encoding).encoding), line: 0 }] };
            });
      for (const { text, line } of texts ?? []) {
        await look(text, line, job, uses);
      }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
        failed++;
      }
    }
    if (uses.places.length) {
      all.push(uses);
    }
  }
  port.postMessage({ uses: all, failed, lines: job.section?.lines, done: true } satisfies FromSeeker);
}
port.on('message', (m: { seek: Seek } | { known: [Key, ObjectDeclaration | null][] }) => {
  if ('seek' in m) {
    void seek(m.seek);
  } else {
    for (const [key, o] of m.known) {
      known.set(key, o);
    }
    answered();
  }
});
