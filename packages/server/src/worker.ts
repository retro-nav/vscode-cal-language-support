// Reads files for the index, in a thread of its own: a key in the editor never waits for it (Q-PER-4).
import { parentPort } from 'node:worker_threads';
import { Names, type ObjectDeclaration, fileDeclarations, largeDeclarations } from '@cal/core';
import { LARGE, withFile } from './disk.ts';

export interface Job { encoding?: string; files: { path: string; seq: number }[] }
/** A part of what a file declares. `state` is there with its last part. */
export interface Part { path: string; seq: number; objects: ObjectDeclaration[]; state?: 'read' | 'other' | 'gone' | 'failed' }

/** The other side unpacks a message at once, so it must stay small: about this many declarations. */
const PORTION = 2000;
/** Portions on their way. More would pile up at the other side; with one, this thread would wait for every answer. */
const AHEAD = 4;

const port = parentPort!, names = new Names();
const load = (path: string, encoding: string | undefined) => withFile(path, (size, read) => (size < LARGE ? { now: fileDeclarations(read(0, size), encoding, names) } : { later: largeDeclarations(size, read, encoding, names) }));

let underway = 0, taken = () => {};
async function read({ files, encoding }: Job) {
  let parts: Part[] = [], weight = 0;
  const send = async (done = false) => {
    port.postMessage({ parts, done });
    parts = []; weight = 0;
    if (++underway >= AHEAD) await new Promise<void>(next => { taken = next; });
  };
  for (const { path, seq } of files) {
    let part: Part = { path, seq, objects: [] };
    try {
      const found = load(path, encoding);
      if (found) for (const o of found) {
        part.objects.push(o);
        weight += 1 + o.fields.length + o.functions.length + o.columns.length;
        if (weight > PORTION) { parts.push(part); await send(); part = { path, seq, objects: [] }; }
      }
      part.state = found ? 'read' : 'other';
    } catch (e) { part.state = (e as NodeJS.ErrnoException).code === 'ENOENT' ? 'gone' : 'failed'; }
    parts.push(part);
    if (++weight > PORTION) await send();
  }
  await send(true);
}
/** One job after another: the next one waits here, so that there is always something to do. */
let work = Promise.resolve();
port.on('message', (m: Job | null) => { if (m) work = work.then(() => read(m)); else { underway--; taken(); } });
