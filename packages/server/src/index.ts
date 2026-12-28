import { type Dirent, promises as fs } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { type FunctionDeclaration, type ObjectDeclaration, type Workspace, fold, moveDown, unpack } from '@cal/core';
import { type Kept, load, save } from './cache.ts';
import { LARGE } from './disk.ts';
import type { Job, Part, Stamp } from './worker.ts';

/** An object and where it is: the path of its file, or the address of a document that has none. */
export interface Found {
  file: string;
  object: ObjectDeclaration;
}
/** A function, the object that has it, and its file. */
export interface FoundFunction extends Found {
  function: FunctionDeclaration;
}
export interface IndexState {
  /** `none` without a folder on this computer; `stopped` by the user: then answers stay incomplete (Q-PER-5). */
  state: 'none' | 'reading' | 'ready' | 'stopped';
  files: number;
  objects: number;
  failed: number;
  waiting: number;
}
const OURS = /\.(?:txt|cal|nav)$/i;
const BATCH = 40;
const MOST_WORKERS = 3; // more are hardly faster, and each needs 200 MB
const threads = () => Math.max(1, Math.min(MOST_WORKERS, availableParallelism() - 1));
/** So many files are asked for their size and time at once. */
const STATS = 200;

/** The path of an address, written in one way, or else the address itself. VS Code writes `c%3A` where others write `C:`. */
export function fileOf(uri: string): string {
  try {
    return plain(fileURLToPath(uri));
  } catch {
    return uri;
  }
}
/** On a Mac the disk may have `o` and `¨` where the editor sends `ö`; both open the file. */
const plain = (path: string) =>
  (process.platform === 'darwin' ? path.normalize('NFC') : path).replace(/^[A-Z]:/, (d) => d.toLowerCase());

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
  /** Size and time of each file when it was read; also of those that are no C/AL. */
  private readonly stamps = new Map<string, Stamp>();
  /** Where declarations are kept for the next session (F-WSP-5). */
  private readonly cache: string | undefined;
  private asked = false;
  /** Files that were read since the cache was written. */
  private fresh = 0;
  private saving = false;

  private state: IndexState['state'] = 'none';
  /** The newest wish for each file; an older answer is dropped. */
  private readonly wanted = new Map<string, number>();
  private readonly partial = new Map<
    string,
    {
      seq: number;
      objects: ObjectDeclaration[];
      sections: { objects: ObjectDeclaration[]; lines: number }[];
      done: number;
    }
  >();
  /** The sizes of files that several threads read together, and the parts that no thread has yet. */
  private readonly sizes = new Map<string, number>();
  private pieces: Job['files'] = [];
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
  constructor(worker: string, changed: () => void = () => {}, cache?: string) {
    this.worker = worker;
    this.changed = changed;
    this.cache = cache;
  }

  // ---- questions

  object(type: string, id: number) {
    return this.objects(type, id)[0]?.object;
  }
  named(type: string, name: string) {
    this.refresh();
    return this.sorted(this.byName.get(`${fold(type)} ${fold(name)}`))[0]?.object;
  }
  /** All objects with this number: two files may have the same one (OBJ-080). Open documents come first, then the order of the paths. */
  objects(type: string, id: number): Found[] {
    this.refresh();
    return this.sorted(this.byId.get(`${fold(type)} ${id}`));
  }
  private sorted(found: Found[] = []) {
    return found.length < 2
      ? found
      : [...found].sort(
          (a, b) => Number(this.open.has(b.file)) - Number(this.open.has(a.file)) || (a.file < b.file ? -1 : 1),
        );
  }
  *all(): Generator<Found> {
    this.refresh();
    for (const [file, objects] of this.shown) {
      for (const object of objects) {
        yield { file, object };
      }
    }
  }
  /** The object at a line of a file, and the function there. */
  around(file: string, line: number): { object?: ObjectDeclaration; function?: FunctionDeclaration } {
    this.refresh();
    const above = <T extends { at: number }>(list: T[]) => {
      let best: T | undefined;
      for (const x of list) {
        if (unpack(x.at).line <= line && (!best || x.at > best.at)) {
          best = x;
        }
      }
      return best;
    };
    const object = above(this.shown.get(file) ?? []);
    return { object, function: object && above(object.functions) };
  }
  /** The files that hold C/AL. */
  paths() {
    return [...this.files.keys()];
  }
  /** The size of a file when it was read. */
  size(file: string) {
    return this.stamps.get(file)?.size ?? 0;
  }
  get codePage() {
    return this.encoding;
  }
  /** The functions that subscribe to an event (DCL-041), wherever they are. */
  subscribers(type: string, id: number | undefined, name: string, event: string): FoundFunction[] {
    this.refresh();
    const found = [id, fold(name)].flatMap((which) => this.byEvent.get(`${fold(type)} ${which} ${fold(event)}`) ?? []);
    return found.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.function.at - b.function.at));
  }
  /** Files that are still to be read. */
  get waiting() {
    return this.wanted.size;
  }
  get status(): IndexState {
    this.refresh();
    let objects = 0;
    for (const found of this.shown.values()) {
      objects += found.length;
    }
    return {
      state: this.state,
      files: this.files.size,
      objects,
      failed: this.unreadable.size,
      waiting: this.wanted.size,
    };
  }
  /** Every file is read, or the time is over. False when an answer may be incomplete. */
  async ready(wait = 0): Promise<boolean> {
    if (this.busy && wait > 0) {
      await new Promise<void>((done) => {
        const timer = setTimeout(finish, wait);
        const waiters = this.waiters;
        function finish() {
          clearTimeout(timer);
          const i = waiters.indexOf(finish);
          if (i >= 0) {
            waiters.splice(i, 1);
          }
          done();
        }
        this.waiters.push(finish);
      });
    }
    return !this.busy && this.state !== 'stopped';
  }
  get busy() {
    return this.walks > 0 || this.wanted.size > 0;
  }

  // ---- documents in the editor

  /** Anything new in the documents is taken in, so that `generation` is right. */
  now() {
    this.refresh();
    return this.generation;
  }
  /** `objects` is asked only when somebody needs them, and again after each `edited`. */
  opened(uri: string, objects: () => ObjectDeclaration[]) {
    const file = fileOf(uri);
    this.open.set(file, objects);
    this.stale.add(file);
  }
  edited(uri: string) {
    const file = fileOf(uri);
    if (this.open.has(file)) {
      this.stale.add(file);
    }
  }
  closed(uri: string) {
    const file = fileOf(uri);
    if (this.open.delete(file)) {
      this.stale.add(file);
    }
  }
  private refresh() {
    if (!this.stale.size) {
      return;
    }
    for (const file of this.stale) {
      this.show(file);
    }
    this.stale.clear();
  }

  // ---- files

  /** Looks through all folders. What is known stays until the new answer is there; files of the same size and time are not read again, unless `anew`. */
  async start(folders = this.folders, encoding = this.encoding, anew = false) {
    this.drop();
    if (anew || encoding !== this.encoding) {
      this.stamps.clear();
    }
    this.folders = folders;
    this.encoding = encoding;
    this.state = folders.length ? 'reading' : 'none';
    const { run } = this;
    this.before = new Set(this.files.keys());
    this.unreadable.clear();
    this.walks++;
    try {
      const kept = this.cache && !this.asked && !anew ? load(this.cache, this.worker, encoding) : undefined;
      this.asked = true;
      for (const folder of folders) {
        await this.walk(folder, run, kept);
      }
      // What lies in a folder that cannot be read now, as on a network that is away, stays known.
      if (run === this.run) {
        const away = [...this.unreadable].map((f) => f + sep);
        for (const file of this.before) {
          if (!away.some((f) => file.startsWith(f))) {
            this.forget(file);
          }
        }
      }
    } finally {
      this.walks--;
    }
    this.settle();
  }
  /** Stops reading; what is known stays, but may be old. */
  stop() {
    if (this.busy) {
      this.state = 'stopped';
    }
    this.drop();
    this.settle();
  }
  private drop() {
    this.run++;
    this.queue = [];
    this.pieces = [];
    this.sizes.clear();
    this.queued.clear();
    this.suspects.clear();
    this.wanted.clear();
    this.partial.clear();
    for (const w of this.workers) {
      void w.terminate();
    }
    this.workers.clear();
  }
  /** What was written, created or deleted. A folder comes as one change, whatever it holds. */
  async filesChanged(changes: { uri: string; deleted: boolean }[]) {
    const gone = new Set<string>();
    const others: string[] = [];
    const { run } = this;
    for (const { uri, deleted } of changes) {
      const file = fileOf(uri);
      if (file !== uri && this.covers(file)) {
        if (deleted) {
          gone.add(file);
        } else {
          others.push(file);
        }
      }
    }
    let folders = false;
    for (const file of gone) {
      if (this.files.has(file) || this.wanted.has(file)) {
        this.forget(file);
      } else {
        this.unreadable.delete(file);
        folders = true;
      }
    }
    // One pass, however many names there are.
    if (folders) {
      for (const known of new Set([...this.files.keys(), ...this.wanted.keys(), ...this.unreadable])) {
        for (let at = known.lastIndexOf(sep); at > 0; at = known.lastIndexOf(sep, at - 1)) {
          if (gone.has(known.slice(0, at))) {
            this.forget(known);
            break;
          }
        }
      }
    }
    this.walks++;
    try {
      await Promise.all(
        others.map(async (file) => {
          const s = await fs.lstat(file).catch(() => undefined);
          if (run !== this.run) {
            return;
          }
          if (s?.isDirectory()) {
            await this.walk(file, run);
          } else if (s?.isFile() && OURS.test(file)) {
            this.want(file, s.size);
          } else if (!s) {
            this.forget(file); // gone again already
          }
        }),
      );
    } finally {
      this.walks--;
      this.settle();
    }
  }
  /** Is this file or folder in the workspace, and not hidden? */
  private covers(file: string) {
    return this.folders.some(
      (f) =>
        file === f || (file.startsWith(f.endsWith(sep) ? f : f + sep) && !file.slice(f.length).split(sep).some(hidden)),
    );
  }

  private async walk(folder: string, run: number, kept?: Promise<Map<string, Kept>>): Promise<void> {
    const todo = [folder];
    const files: string[] = [];
    for (let at = todo.pop(); at !== undefined; at = todo.pop()) {
      let entries: Dirent[];
      try {
        entries = await fs.readdir(at, { withFileTypes: true });
      } catch (e) {
        if (run === this.run && ((e as NodeJS.ErrnoException).code !== 'ENOENT' || this.folders.includes(at))) {
          this.unreadable.add(at);
        }
        continue;
      }
      if (run !== this.run) {
        return;
      }
      // Links are not followed: they may lead in circles.
      for (const e of entries) {
        if (hidden(e.name)) {
          continue;
        }
        if (e.isDirectory()) {
          todo.push(plain(join(at, e.name)));
        } else if (e.isFile() && OURS.test(e.name)) {
          files.push(plain(join(at, e.name)));
        }
      }
    }
    // The cache first: a file may change while it is loaded, and an older size and time would make its old contents count.
    const known = await kept;
    for (let i = 0; i < files.length; i += STATS) {
      const some = files.slice(i, i + STATS);
      const stats = await Promise.all(some.map((f) => fs.stat(f).catch(() => undefined)));
      if (run !== this.run) {
        return;
      }
      some.forEach((file, n) => {
        const s = stats[n];
        const same = (k: Stamp | undefined) => !!s && k?.size === s.size && k.time === s.mtimeMs;
        const one = known?.get(file);
        if (same(this.stamps.get(file))) {
          this.before.delete(file); // and what it declares is known
        } else if (one && same(one) && !this.stamps.has(file) && !this.wanted.has(file)) {
          this.keep(file, one);
        } else {
          this.want(file, s?.size);
        }
      });
    }
  }
  /** Takes what the cache says of a file. */
  private keep(file: string, { size, time, objects }: Kept) {
    this.before.delete(file);
    this.stamps.set(file, { size, time });
    if (objects) {
      this.files.set(file, objects);
      this.show(file);
    } else if (this.files.delete(file)) {
      this.stale.add(file);
    }
  }
  /** Writes the cache when much has changed. A file that is missing in it is only read again. */
  private async remember() {
    if (!this.cache || this.saving || this.state !== 'ready' || this.fresh <= Math.min(500, this.stamps.size / 20)) {
      return;
    }
    this.saving = true;
    this.fresh = 0;
    const all = [...this.stamps].map(([file, stamp]): [string, Kept] => [
      file,
      { ...stamp, objects: this.files.get(file) },
    ]);
    try {
      await save(this.cache, this.worker, this.encoding, all);
    } catch {
      /* the next session reads everything */
    } finally {
      this.saving = false;
    }
  }
  private want(file: string, size = 0) {
    this.before.delete(file);
    this.stamps.delete(file);
    if (size >= LARGE) {
      this.sizes.set(file, size);
    } else {
      this.sizes.delete(file);
    }
    this.pieces = this.pieces.filter((p) => p.path !== file);
    this.wanted.set(file, ++this.seq);
    this.partial.delete(file);
    if (!this.queued.has(file)) {
      this.queued.add(file);
      this.queue.push(file);
    }
    this.pump();
  }
  private forget(file: string) {
    this.wanted.delete(file);
    this.partial.delete(file);
    this.unreadable.delete(file);
    this.stamps.delete(file);
    this.sizes.delete(file);
    if (this.files.delete(file)) {
      this.stale.add(file);
    }
  }

  private next(): Job | undefined {
    const files: Job['files'] = [];
    const piece = this.pieces.shift();
    if (piece) {
      return { files: [piece], encoding: this.encoding };
    }
    while (files.length < BATCH && this.queue.length) {
      const path = this.queue[this.queue.length - 1];
      const seq = this.wanted.get(path);
      const alone = this.suspects.has(path);
      const size = this.sizes.get(path) ?? 0;
      if ((alone || size) && files.length) {
        break;
      }
      this.queue.pop();
      this.queued.delete(path);
      if (size && !alone && seq !== undefined) {
        // so many threads share it
        const of = threads();
        const step = Math.ceil(size / of / 4) * 4;
        this.pieces = Array.from({ length: of }, (_, index) => ({
          path,
          seq,
          section: { index, of, from: index * step, to: index === of - 1 ? size : (index + 1) * step },
        }));
        return this.next();
      }
      if (seq !== undefined) {
        files.push({ path, seq });
      }
      if (alone && files.length) {
        break;
      }
    }
    return files.length ? { files, encoding: this.encoding } : undefined;
  }
  private pumping = false;
  /** Soon, so that many files found together make full batches. */
  private pump() {
    if (this.pumping) {
      return;
    }
    this.pumping = true;
    setImmediate(() => {
      this.pumping = false;
      while (this.workers.size < threads() && (this.queue.length || this.pieces.length)) {
        this.hire();
      }
    });
  }
  private hire() {
    const first = this.next();
    if (!first) {
      return;
    }
    const worker = new Worker(this.worker, {
      resourceLimits: { maxYoungGenerationSizeMb: 32, maxOldGenerationSizeMb: 1024 },
    });
    const { workers } = this;
    /** What this thread was given and has not finished, in order. */
    const jobs: Job[] = [];
    const give = (job: Job | undefined) => {
      if (job) {
        jobs.push(job);
        worker.postMessage(job);
      }
    };
    workers.add(worker);
    /** A thread that ended without an answer was ended by a file of its first job: each is read again on its own, and that one given up. */
    const lost = () => {
      if (!workers.delete(worker)) {
        return;
      }
      jobs.forEach(({ files }, i) => {
        for (const f of files) {
          if (this.wanted.get(f.path) !== f.seq) {
            continue;
          }
          if (i === 0 && files.length === 1) {
            this.take({ path: f.path, seq: f.seq, objects: [], state: 'failed' });
            continue;
          }
          if (i === 0) {
            this.suspects.add(f.path);
          }
          this.want(f.path, this.sizes.get(f.path));
        }
      });
      this.pump();
      this.settle();
    };
    worker.on('message', ({ parts, done }: { parts: Part[]; done: boolean }) => {
      if (!workers.has(worker)) {
        return;
      }
      for (const p of parts) {
        this.take(p);
      }
      worker.postMessage(null);
      if (!done) {
        this.changed();
        return;
      }
      jobs.shift();
      give(this.next());
      if (!jobs.length) {
        workers.delete(worker);
        void worker.terminate();
      }
      this.settle();
    });
    worker.on('error', lost);
    worker.on('exit', lost);
    give(first);
    if (!first.files[0].section) {
      give(this.next()); // the parts of one file are for all threads
    }
  }

  private take({ path, seq, objects, state, stamp, section }: Part) {
    if (this.wanted.get(path) !== seq) {
      return;
    }
    let known = this.partial.get(path);
    if (!known) {
      this.partial.set(path, (known = { seq, objects: [], sections: [], done: 0 }));
    }
    const into = section ? (known.sections[section.index] ??= { objects: [], lines: 0 }) : known;
    for (const o of objects) {
      into.objects.push(o);
    }
    if (!state) {
      return;
    }
    if (section && state === 'read') {
      known.sections[section.index].lines = section.lines;
      if (++known.done < section.of) {
        return;
      }
      // Each part has counted its lines from its own beginning.
      let lines = 0;
      for (const s of known.sections) {
        moveDown(s.objects, lines);
        lines += s.lines;
        for (const o of s.objects) {
          known.objects.push(o);
        }
      }
    }
    this.partial.delete(path);
    this.wanted.delete(path);
    this.suspects.delete(path);
    this.sizes.delete(path);
    if (state === 'read') {
      this.unreadable.delete(path);
      if (stamp) {
        this.stamps.set(path, stamp);
      }
      this.fresh++;
      this.files.set(path, known.objects);
      this.show(path);
      return;
    }
    this.forget(path);
    if (state === 'other' && stamp) {
      this.stamps.set(path, stamp);
    }
    if (state === 'failed') {
      this.unreadable.add(path);
    }
  }
  private settle() {
    if (!this.busy) {
      if (this.state === 'reading') {
        this.state = 'ready';
      }
      void this.remember();
      for (const w of this.waiters.splice(0)) {
        w();
      }
    }
    this.changed();
  }

  // ---- by number and name

  private show(file: string) {
    this.generation++;
    for (const o of this.shown.get(file) ?? []) {
      for (const [map, key] of this.keys(o)) {
        const left = map.get(key)?.filter((f) => f.file !== file);
        if (left?.length) {
          map.set(key, left);
        } else {
          map.delete(key);
        }
      }
    }
    for (const o of this.shown.get(file) ?? []) {
      for (const [key] of events(o)) {
        const left = this.byEvent.get(key)?.filter((f) => f.file !== file);
        if (left?.length) {
          this.byEvent.set(key, left);
        } else {
          this.byEvent.delete(key);
        }
      }
    }
    const objects = this.open.get(file)?.() ?? this.files.get(file);
    if (!objects) {
      this.shown.delete(file);
      return;
    }
    this.shown.set(file, objects);
    for (const object of objects) {
      for (const [key, f] of events(object)) {
        const one = { file, object, function: f };
        const all = this.byEvent.get(key);
        if (all) {
          all.push(one);
        } else {
          this.byEvent.set(key, [one]);
        }
      }
    }
    for (const object of objects) {
      for (const [map, key] of this.keys(object)) {
        const all = map.get(key);
        if (all) {
          all.push({ file, object });
        } else {
          map.set(key, [{ file, object }]);
        }
      }
    }
  }
  private keys(o: ObjectDeclaration): [Map<string, Found[]>, string][] {
    const type = fold(o.type);
    return [
      [this.byId, `${type} ${o.id}`],
      [this.byName, `${type} ${fold(o.name)}`],
    ];
  }
}
function* events(o: ObjectDeclaration): Generator<[string, FunctionDeclaration]> {
  if (o.type === 'Codeunit') {
    for (const f of o.functions) {
      if (f.subscribes) {
        yield [`${fold(f.subscribes.type)} ${fold(f.subscribes.object)} ${fold(f.subscribes.event)}`, f];
      }
    }
  }
}
const hidden = (name: string) => name.startsWith('.') || name === 'node_modules';
