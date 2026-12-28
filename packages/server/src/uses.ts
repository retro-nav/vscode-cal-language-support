import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import type { Index } from './index.ts';
import type { FromSeeker, Key, Seek, Uses } from './seeker.ts';

const MOST_THREADS = 3, BATCH = 40;
export interface Search { identity: string; words: string[]; /** Files that are looked at elsewhere, because they are open. */ without: Set<string> }

/** Uses of one thing in all files of the workspace (RES-020). Ends early when `stopped`; `failed` files could not be read. */
export async function usesInFiles(index: Index, program: string, { identity, words, without }: Search, stopped: () => boolean, progress: (done: number, all: number) => void): Promise<{ uses: Uses[]; failed: number }> {
  const files = index.paths().filter(f => !without.has(f)), uses: Uses[] = [], threads = new Set<Worker>();
  let next = 0, done = 0, failed = 0;
  const answer = ([type, name]: string[], key: Key): [Key, ReturnType<Index['object']> | null] => [key, (name === undefined ? undefined : /^\d+$/.test(name) && key[type.length] === ' ' ? index.object(type, Number(name)) : index.named(type, name)) ?? null];
  const one = () => new Promise<void>(finish => {
    const thread = new Worker(program, { resourceLimits: { maxYoungGenerationSizeMb: 32, maxOldGenerationSizeMb: 1024 } });
    let mine: string[] = [];
    threads.add(thread);
    const give = () => {
      mine = stopped() ? [] : files.slice(next, next += BATCH);
      if (!mine.length) { end(); return; }
      thread.postMessage({ seek: { files: mine, encoding: index.codePage, identity, words } satisfies Seek });
    };
    const end = () => { if (threads.delete(thread)) { clearInterval(watch); void thread.terminate(); finish(); } };
    /** A file that ends the thread is a file that could not be read; the others go on. */
    const lost = () => { if (threads.has(thread)) { failed += mine.length; end(); } };
    const watch = setInterval(() => { if (stopped()) end(); }, 100);
    thread.on('message', (m: FromSeeker) => {
      if ('need' in m) { thread.postMessage({ known: m.need.map(key => { const at = key.search(/[ :]/); return answer([key.slice(0, at), key.slice(at + 1)], key); }) }); return; }
      if (m.uses) uses.push(...m.uses);
      failed += m.failed ?? 0; done += mine.length;
      progress(done, files.length);
      give();
    });
    thread.on('error', lost);
    thread.on('exit', lost);
    give();
  });
  const wanted = Math.min(MOST_THREADS, Math.max(1, availableParallelism() - 1), Math.ceil(files.length / BATCH));
  await Promise.all(Array.from({ length: wanted }, one));
  if (!stopped()) failed += Math.max(0, files.length - next); // no thread was left for these
  return { uses, failed };
}
