import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import type { Section } from '@cal/core';
import { LARGE } from './disk.ts';
import type { Index } from './index.ts';
import type { FromSeeker, Key, Seek, Uses } from './seeker.ts';

const MOST_THREADS = 3;
const BATCH = 40;
export interface Search extends Pick<Seek, 'identity' | 'words' | 'number' | 'rows'> {
  /** The text of open documents, as it is at the beginning. */ open: Map<string, string>;
}

/** Uses of one thing in all files of the workspace (RES-020). Ends early when `stopped`; `failed` files could not be read. */
export async function usesInFiles(
  index: Index,
  program: string,
  { open, ...wanted }: Search,
  stopped: () => boolean,
  progress: (done: number, all: number) => void,
): Promise<{ uses: Uses[]; failed: number }> {
  const uses: Uses[] = [];
  const threads = new Set<Worker>();
  const most = Math.min(MOST_THREADS, Math.max(1, availableParallelism() - 1));
  interface Task {
    files: string[];
    section?: Section & { index: number };
    uses?: Uses[];
    lines?: number;
  }
  const tasks: Task[] = [];
  const large = new Map<string, Task[]>();
  const small: string[] = [...open.keys()];
  const unread = new Set<string>();
  for (const file of index.paths()) {
    if (!open.has(file)) {
      const size = index.size(file);
      const of = most * 2;
      const step = Math.ceil(size / of / 4) * 4;
      if (size < LARGE) {
        small.push(file);
        continue;
      }
      // Several threads share a large file. Nobody knows on which line a part begins before those above it are read.
      const parts = Array.from(
        { length: of },
        (_, i): Task => ({
          files: [file],
          section: { index: i, from: i * step, to: i === of - 1 ? size : (i + 1) * step },
        }),
      );
      large.set(file, parts);
      tasks.push(...parts);
    }
  }
  for (let i = 0; i < small.length; i += BATCH) {
    tasks.push({ files: small.slice(i, i + BATCH) });
  }
  const all = tasks.reduce((n, t) => n + t.files.length, 0);
  let next = 0;
  let done = 0;
  let failed = 0;
  const answer = ([type, name]: string[], key: Key): [Key, ReturnType<Index['object']> | null] => [
    key,
    (name === undefined
      ? undefined
      : /^\d+$/.test(name) && key[type.length] === ' '
        ? index.object(type, Number(name))
        : index.named(type, name)) ?? null,
  ];
  /** A large file is one file, however many of its parts were lost. */
  const lose = (task: Task, files: number) => {
    if (task.section) {
      unread.add(task.files[0]);
    } else {
      failed += files;
    }
  };
  const one = () =>
    new Promise<void>((finish) => {
      const thread = new Worker(program, {
        resourceLimits: { maxYoungGenerationSizeMb: 32, maxOldGenerationSizeMb: 1024 },
      });
      let mine: Task | undefined;
      threads.add(thread);
      const give = () => {
        mine = stopped() ? undefined : tasks[next++];
        if (!mine) {
          end();
          return;
        }
        const { files, section } = mine;
        const texts = Object.fromEntries(files.filter((f) => open.has(f)).map((f) => [f, open.get(f)!]));
        thread.postMessage({ seek: { files, section, texts, encoding: index.codePage, ...wanted } satisfies Seek });
      };
      const end = () => {
        if (threads.delete(thread)) {
          clearInterval(watch);
          void thread.terminate();
          finish();
        }
      };
      /** A file that ends the thread is a file that could not be read; the others go on. */
      const lost = () => {
        if (threads.has(thread)) {
          if (mine) {
            lose(mine, mine.files.length);
          }
          end();
        }
      };
      const watch = setInterval(() => {
        if (stopped()) {
          end();
        }
      }, 100);
      thread.on('message', (m: FromSeeker) => {
        if ('need' in m) {
          thread.postMessage({
            known: m.need.map((key) => {
              const at = key.search(/[ :]/);
              return answer([key.slice(0, at), key.slice(at + 1)], key);
            }),
          });
          return;
        }
        if (mine!.section) {
          mine!.uses = m.uses;
          mine!.lines = m.lines;
        } else {
          for (const u of m.uses ?? []) {
            uses.push(u);
          }
        }
        if (m.failed) {
          lose(mine!, m.failed);
        }
        done += mine!.files.length;
        progress(done, all);
        give();
      });
      thread.on('error', lost);
      thread.on('exit', lost);
      give();
    });
  await Promise.all(Array.from({ length: Math.min(most, tasks.length) }, one));
  if (!stopped()) {
    for (const task of tasks.slice(next)) {
      lose(task, task.files.length); // no thread was left for these
    }
  }
  for (const [file, parts] of large) {
    const found: Uses = { file, places: [] };
    let line = 0;
    for (const { uses, lines } of parts) {
      if (lines === undefined) {
        break; // stopped or lost: the lines of what follows are unknown
      }
      for (const u of uses ?? []) {
        for (const [l, ...rest] of u.places) {
          found.places.push([line + l, ...rest]);
        }
      }
      line += lines;
    }
    if (found.places.length) {
      uses.push(found);
    }
  }
  return { uses, failed: failed + unread.size };
}
