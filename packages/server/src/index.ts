import { type Dirent, promises as fs } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { type FunctionDeclaration, type ObjectDeclaration, type Workspace, fold } from '@cal/core';
import type { Job, Part } from './worker.ts';

/** An object and where it is: the path of its file, or the address of a document that has none. */
export interface Found { file: string; object: ObjectDeclaration }
/** A function, the object that has it, and its file. */
export interface FoundFunction extends Found { function: FunctionDeclaration }
export interface IndexState {
  /** `none` without a folder on this computer; `stopped` by the user: then answers stay incomplete (Q-PER-5). */
  state: 'none' | 'reading' | 'ready' | 'stopped';
  files: number; objects: number; failed: number; waiting: number;
}
const OURS = /\.(?:txt|cal|nav)$/i, BATCH = 40, MOST_WORKERS = 3; // more are hardly faster, and each needs 200 MB

/** The path of an address, written in one way, or else the address itself. VS Code writes `c%3A` where others write `C:`. */
export function fileOf(uri: string): string {
  try { return plain(fileURLToPath(uri)); } catch { return uri; }
}
/** On a Mac the disk may have `o` and `¨` where the editor sends `ö`; both open the file. */
const plain = (path: string) => (process.platform === 'darwin' ? path.normalize('NFC') : path).replace(/^[A-Z]:/, d => d.toLowerCase());

/** The objects of the whole workspace. What is open in the editor counts, and not its file. */
export class Index implements Workspace {
  private readonly worker: string;
  private readonly changed: () => void;
  private readonly files = new Map<string, ObjectDeclaration[]>();
  private readonly open = new Map<string, () => ObjectDeclaration[]>();
  /** Documents that changed since somebody last asked. */
  private readonly stale = new Set<string>();
  private readonly shown = new Map<string, ObjectDeclaration[]>();
  private readonly byId = new Map<string, Found[]>();
  private readonly byName = new Map<string, Found[]>();
  private readonly byEvent = new Map<string, FoundFunction[]>();
  /** Files and folders that could not be read. */
  private readonly unreadable = new Set<string>();
  /** While everything is read again: the files that have not been seen yet. */
  private before = new Set<string>();
  private folders: string[] = [];
  private encoding: string | undefined;

  private state: IndexState['state'] = 'none';
  /** The newest wish for each file; an older answer is dropped. */
  private readonly wanted = new Map<string, number>();
  private readonly partial = new Map<string, { seq: number; objects: ObjectDeclaration[] }>();
  private queue: string[] = [];
  private readonly queued = new Set<string>();
  /** Files of a batch that ended a thread. */
  private readonly suspects = new Set<string>();
  private readonly workers = new Set<Worker>();
  /** Grows with every change of what is known; answers made before it may be old. */
  generation = 0;
  private seq = 0;
  private run = 0;
  private walks = 0;
  private waiters: (() => void)[] = [];

  /** `changed` is called when there may be progress to show. */
  constructor(worker: string, changed: () => void = () => {}) { this.worker = worker; this.changed = changed; }

  // ---- questions

  object(type: string, id: number) { return this.objects(type, id)[0]?.object; }
  named(type: string, name: string) { this.refresh(); return this.sorted(this.byName.get(`${fold(type)} ${fold(name)}`))[0]?.object; }
  /** All objects with this number: two files may have the same one (OBJ-080). Open documents come first, then the order of the paths. */
  objects(type: string, id: number): Found[] { this.refresh(); return this.sorted(this.byId.get(`${fold(type)} ${id}`)); }
  private sorted(found: Found[] = []) {
    return found.length < 2 ? found : [...found].sort((a, b) => Number(this.open.has(b.file)) - Number(this.open.has(a.file)) || (a.file < b.file ? -1 : 1));
  }
  *all(): Generator<Found> { this.refresh(); for (const [file, objects] of this.shown) for (const object of objects) yield { file, object }; }
  /** The files that hold C/AL. */
  paths() { return [...this.files.keys()]; }
  get codePage() { return this.encoding; }
  /** The functions that subscribe to an event (DCL-041), wherever they are. */
  subscribers(type: string, id: number | undefined, name: string, event: string): FoundFunction[] {
    this.refresh();
    const found = [id, fold(name)].flatMap(which => this.byEvent.get(`${fold(type)} ${which} ${fold(event)}`) ?? []);
    return found.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.function.at - b.function.at));
  }
  /** Files that are still to be read. */
  get waiting() { return this.wanted.size; }
  get status(): IndexState {
    this.refresh();
    let objects = 0;
    for (const found of this.shown.values()) objects += found.length;
    return { state: this.state, files: this.files.size, objects, failed: this.unreadable.size, waiting: this.wanted.size };
  }
  /** Every file is read, or the time is over. False when an answer may be incomplete. */
  async ready(wait = 0): Promise<boolean> {
    if (this.busy && wait > 0) await new Promise<void>(done => {
      const timer = setTimeout(finish, wait), waiters = this.waiters;
      function finish() { clearTimeout(timer); const i = waiters.indexOf(finish); if (i >= 0) waiters.splice(i, 1); done(); }
      this.waiters.push(finish);
    });
    return !this.busy && this.state !== 'stopped';
  }
  get busy() { return this.walks > 0 || this.wanted.size > 0; }

  // ---- documents in the editor

  /** Anything new in the documents is taken in, so that `generation` is right. */
  now() { this.refresh(); return this.generation; }
  /** `objects` is asked only when somebody needs them, and again after each `edited`. */
  opened(uri: string, objects: () => ObjectDeclaration[]) { const file = fileOf(uri); this.open.set(file, objects); this.stale.add(file); }
  edited(uri: string) { const file = fileOf(uri); if (this.open.has(file)) this.stale.add(file); }
  closed(uri: string) { const file = fileOf(uri); if (this.open.delete(file)) this.stale.add(file); }
  private refresh() {
    if (!this.stale.size) return;
    for (const file of this.stale) this.show(file);
    this.stale.clear();
  }

  // ---- files

  /** Reads all folders from the beginning. What is known stays until the new answer is there. */
  async start(folders = this.folders, encoding = this.encoding) {
    this.drop();
    this.folders = folders; this.encoding = encoding;
    this.state = folders.length ? 'reading' : 'none';
    const { run } = this;
    this.before = new Set(this.files.keys());
    this.unreadable.clear();
    this.walks++;
    try {
      for (const folder of folders) await this.walk(folder, run);
      // What lies in a folder that cannot be read now, as on a network that is away, stays known.
      if (run === this.run) { const away = [...this.unreadable].map(f => f + sep); for (const file of this.before) if (!away.some(f => file.startsWith(f))) this.forget(file); }
    } finally { this.walks--; }
    this.settle();
  }
  /** Stops reading; what is known stays, but may be old. */
  stop() { if (this.busy) this.state = 'stopped'; this.drop(); this.settle(); }
  private drop() {
    this.run++;
    this.queue = []; this.queued.clear(); this.suspects.clear(); this.wanted.clear(); this.partial.clear();
    for (const w of this.workers) void w.terminate();
    this.workers.clear();
  }
  /** What was written, created or deleted. A folder comes as one change, whatever it holds. */
  async filesChanged(changes: { uri: string; deleted: boolean }[]) {
    const gone = new Set<string>(), others: string[] = [], { run } = this;
    for (const { uri, deleted } of changes) { const file = fileOf(uri); if (file !== uri && this.covers(file)) if (deleted) gone.add(file); else others.push(file); }
    let folders = false;
    for (const file of gone) if (this.files.has(file) || this.wanted.has(file)) this.forget(file); else { this.unreadable.delete(file); folders = true; }
    // One pass, however many names there are.
    if (folders) for (const known of new Set([...this.files.keys(), ...this.wanted.keys(), ...this.unreadable])) {
      for (let at = known.lastIndexOf(sep); at > 0; at = known.lastIndexOf(sep, at - 1)) if (gone.has(known.slice(0, at))) { this.forget(known); break; }
    }
    this.walks++;
    try {
      await Promise.all(others.map(async file => {
        const s = await fs.lstat(file).catch(() => undefined);
        if (run !== this.run) return;
        if (s?.isDirectory()) await this.walk(file, run);
        else if (s?.isFile() && OURS.test(file)) this.want(file);
        else if (!s) this.forget(file); // gone again already
      }));
    } finally { this.walks--; this.settle(); }
  }
  /** Is this file or folder in the workspace, and not hidden? */
  private covers(file: string) { return this.folders.some(f => file === f || (file.startsWith(f.endsWith(sep) ? f : f + sep) && !file.slice(f.length).split(sep).some(hidden))); }

  private async walk(folder: string, run: number): Promise<void> {
    const todo = [folder];
    for (let at = todo.pop(); at !== undefined; at = todo.pop()) {
      let entries: Dirent[];
      try { entries = await fs.readdir(at, { withFileTypes: true }); } catch (e) {
        if (run === this.run && ((e as NodeJS.ErrnoException).code !== 'ENOENT' || this.folders.includes(at))) this.unreadable.add(at);
        continue;
      }
      if (run !== this.run) return;
      // Links are not followed: they may lead in circles.
      for (const e of entries) { if (hidden(e.name)) continue; if (e.isDirectory()) todo.push(plain(join(at, e.name))); else if (e.isFile() && OURS.test(e.name)) this.want(plain(join(at, e.name))); }
      this.pump();
    }
  }
  private want(file: string) {
    this.before.delete(file);
    this.wanted.set(file, ++this.seq);
    this.partial.delete(file);
    if (!this.queued.has(file)) { this.queued.add(file); this.queue.push(file); }
    this.pump();
  }
  private forget(file: string) { this.wanted.delete(file); this.partial.delete(file); this.unreadable.delete(file); if (this.files.delete(file)) this.stale.add(file); }

  private next(): Job | undefined {
    const files: Job['files'] = [];
    while (files.length < BATCH && this.queue.length) {
      const path = this.queue[this.queue.length - 1], seq = this.wanted.get(path), alone = this.suspects.has(path);
      if (alone && files.length) break;
      this.queue.pop(); this.queued.delete(path);
      if (seq !== undefined) files.push({ path, seq });
      if (alone && files.length) break;
    }
    return files.length ? { files, encoding: this.encoding } : undefined;
  }
  private pumping = false;
  /** Soon, so that many files found together make full batches. */
  private pump() {
    if (this.pumping) return;
    this.pumping = true;
    setImmediate(() => {
      this.pumping = false;
      const most = Math.max(1, Math.min(MOST_WORKERS, availableParallelism() - 1));
      while (this.workers.size < most && this.queue.length) this.hire();
    });
  }
  private hire() {
    const first = this.next();
    if (!first) return;
    const worker = new Worker(this.worker, { resourceLimits: { maxYoungGenerationSizeMb: 32, maxOldGenerationSizeMb: 1024 } }), { workers } = this;
    /** What this thread was given and has not finished, in order. */
    const jobs: Job[] = [];
    const give = (job: Job | undefined) => { if (job) { jobs.push(job); worker.postMessage(job); } };
    workers.add(worker);
    /** A thread that ended without an answer was ended by a file of its first job: each is read again on its own, and that one given up. */
    const lost = () => {
      if (!workers.delete(worker)) return;
      jobs.forEach(({ files }, i) => {
        for (const f of files) {
          if (this.wanted.get(f.path) !== f.seq) continue;
          if (i === 0 && files.length === 1) { this.take({ ...f, objects: [], state: 'failed' }); continue; }
          if (i === 0) this.suspects.add(f.path);
          this.want(f.path);
        }
      });
      this.pump();
      this.settle();
    };
    worker.on('message', ({ parts, done }: { parts: Part[]; done: boolean }) => {
      if (!workers.has(worker)) return;
      for (const p of parts) this.take(p);
      worker.postMessage(null);
      if (!done) { this.changed(); return; }
      jobs.shift();
      give(this.next());
      if (!jobs.length) { workers.delete(worker); void worker.terminate(); }
      this.settle();
    });
    worker.on('error', lost);
    worker.on('exit', lost);
    give(first);
    give(this.next());
  }

  private take({ path, seq, objects, state }: Part) {
    if (this.wanted.get(path) !== seq) return;
    let known = this.partial.get(path);
    if (!known) this.partial.set(path, known = { seq, objects: [] });
    for (const o of objects) known.objects.push(o);
    if (!state) return;
    this.partial.delete(path); this.wanted.delete(path); this.suspects.delete(path);
    if (state === 'read') { this.unreadable.delete(path); this.files.set(path, known.objects); this.show(path); return; }
    this.forget(path);
    if (state === 'failed') this.unreadable.add(path);
  }
  private settle() {
    if (!this.busy) {
      if (this.state === 'reading') this.state = 'ready';
      for (const w of this.waiters.splice(0)) w();
    }
    this.changed();
  }

  // ---- by number and name

  private show(file: string) {
    this.generation++;
    for (const o of this.shown.get(file) ?? []) for (const [map, key] of this.keys(o)) {
      const left = map.get(key)?.filter(f => f.file !== file);
      if (left?.length) map.set(key, left); else map.delete(key);
    }
    for (const o of this.shown.get(file) ?? []) for (const [key] of events(o)) { const left = this.byEvent.get(key)?.filter(f => f.file !== file); if (left?.length) this.byEvent.set(key, left); else this.byEvent.delete(key); }
    const objects = this.open.get(file)?.() ?? this.files.get(file);
    if (!objects) { this.shown.delete(file); return; }
    this.shown.set(file, objects);
    for (const object of objects) for (const [key, f] of events(object)) { const one = { file, object, function: f }, all = this.byEvent.get(key); if (all) all.push(one); else this.byEvent.set(key, [one]); }
    for (const object of objects) for (const [map, key] of this.keys(object)) { const all = map.get(key); if (all) all.push({ file, object }); else map.set(key, [{ file, object }]); }
  }
  private keys(o: ObjectDeclaration): [Map<string, Found[]>, string][] { const type = fold(o.type); return [[this.byId, `${type} ${o.id}`], [this.byName, `${type} ${fold(o.name)}`]]; }
}
function* events(o: ObjectDeclaration): Generator<[string, FunctionDeclaration]> {
  if (o.type === 'Codeunit') for (const f of o.functions) if (f.subscribes) yield [`${fold(f.subscribes.type)} ${fold(f.subscribes.object)} ${fold(f.subscribes.event)}`, f];
}
const hidden = (name: string) => name.startsWith('.') || name === 'node_modules';
