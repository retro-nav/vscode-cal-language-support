import { type Stats, promises as fs } from 'node:fs';
import { sep } from 'node:path';
import type { FunctionDeclaration, ObjectDeclaration, Workspace } from '@cal/core';
import { type Kept, loadCache, saveCache } from './cache.ts';
import { FileReader, type ReadFile } from '../reading/file-reader.ts';
import { type Found, type FoundFunction, ObjectLookup } from './object-lookup.ts';
import { listFiles } from '../files/folders.ts';
import { type FileChoice, everyFile } from '../files/project-files.ts';
import { fileOf, foldersAround, isHidden, isInside, mayBeCal } from '../files/paths.ts';
import type { Stamp } from '../reading/worker.ts';

export interface IndexState {
  /** `none` without a folder on this computer; `stopped` by the user: then answers stay incomplete (Q-PER-5). */
  state: 'none' | 'reading' | 'ready' | 'stopped';
  files: number;
  objects: number;
  failed: number;
  waiting: number;
}
/** So many files are asked for their size and time at once. */
const STAT_BATCH = 200;
/** The cache is written again when more files than this were read since, or more than one of so many. */
const MANY_FILES = 500;
const MANY_ONE_OF = 20;

/** Linux allows names that are no UTF-8. They are listed with this sign, and nobody can open them so. */
const hasUnreadableName = (path: string) => path.includes('\ufffd');
const isSame = (stamp: Stamp | undefined, stats: Stats) => stamp?.size === stats.size && stamp.time === stats.mtimeMs;

/** The objects of the whole workspace. What is open in the editor counts, and not its file. */
export class Index implements Workspace {
  private readonly program: string;
  private readonly changed: () => void;
  /** Where declarations are kept for the next session (F-WSP-5). */
  private readonly cache: string | undefined;
  private readonly reader: FileReader;
  private readonly lookup = new ObjectLookup();
  /** What the files on the disk declare; without those that are no C/AL. */
  private readonly files = new Map<string, ObjectDeclaration[]>();
  /** Size and time of each file when it was read; also of those that are no C/AL. */
  private readonly stamps = new Map<string, Stamp>();
  private readonly open = new Map<string, () => ObjectDeclaration[]>();
  /** Files and documents that changed since somebody last asked. */
  private readonly stale = new Set<string>();
  /** Files and folders that could not be read. */
  private readonly unreadable = new Set<string>();
  /** While everything is read again: the files that have not been seen yet. */
  private unseen = new Set<string>();
  private readonly links = new Set<string>();
  private folders: string[] = [];
  private encoding: string | undefined;
  private choice: FileChoice = everyFile;
  private state: IndexState['state'] = 'none';
  private isCacheUsed = false;
  private isSaving = false;
  private readSinceSaved = 0;
  /** Grows with every change of what is known; answers made before it may be old. */
  generation = 0;
  /** Grows only when a file with C/AL on the disk is read or gone, or a file cannot be read. */
  fileGeneration = 0;
  /** Which start this is: what an older one still finds is dropped. */
  private run = 0;
  /** What a folder has listed, and nobody could find. */
  private readonly missing = new Set<string>();
  /** How many looks through folders are under way. */
  private walks = 0;
  private waiters: (() => void)[] = [];

  /** `changed` is called when there may be progress to show. */
  constructor(program: string, changed: () => void = () => {}, cache?: string) {
    this.program = program;
    this.changed = changed;
    this.cache = cache;
    this.reader = new FileReader(program, {
      fileRead: (file) => this.fileRead(file),
      progressed: () => this.changed(),
      jobEnded: () => this.settle(),
    });
  }

  // ---- questions

  object(type: string, id: number) {
    return this.objects(type, id)[0]?.object;
  }
  named(type: string, name: string) {
    this.refresh();
    return this.sorted(this.lookup.named(type, name))[0]?.object;
  }
  isDoubled({ type, id }: ObjectDeclaration): boolean {
    this.refresh();
    return this.lookup.numbered(type, id).length > 1;
  }
  /** All objects with this number: two files may have the same one (OBJ-080). Open documents come first, then the order of the paths. */
  objects(type: string, id: number): Found[] {
    this.refresh();
    return this.sorted(this.lookup.numbered(type, id));
  }
  private sorted(found: Found[]) {
    if (found.length < 2) {
      return found;
    }
    const isOpen = ({ file }: Found) => Number(this.open.has(file));
    return [...found].sort((a, b) => isOpen(b) - isOpen(a) || (a.file < b.file ? -1 : 1));
  }
  *all(): Generator<Found> {
    this.refresh();
    yield* this.lookup.all();
  }
  /** The object at a line of a file, and the function there. */
  around(file: string, line: number): { object?: ObjectDeclaration; function?: FunctionDeclaration } {
    this.refresh();
    return this.lookup.around(file, line);
  }
  /** What the file itself declares, whatever a document says; undefined when there is no such file with C/AL. */
  declaredOnDisk(file: string): readonly ObjectDeclaration[] | undefined {
    return this.files.get(file);
  }
  /** The files that hold C/AL. */
  paths() {
    return [...this.files.keys()];
  }
  /** Files and folders that could not be read, so that nobody knows what is in them. */
  unread() {
    return [...this.unreadable];
  }
  /** Files and folders that were listed since the start and could not be found: deleted meanwhile, or their name cannot be written in Unicode. */
  notFound() {
    return [...this.missing];
  }
  /** Files that a name such as `.txt` would allow, and that do not begin like C/AL (FMT-002). */
  others() {
    return [...this.stamps.keys()].filter((file) => !this.files.has(file));
  }
  /** Size and time of every file that was looked into, C/AL or not. */
  stampsOfFiles(): ReadonlyMap<string, Stamp> {
    return this.stamps;
  }
  /** Links to files and folders, as they were found when the folders were looked through. Nobody follows them. */
  linksLeftOut() {
    return [...this.links];
  }
  /** The size of a file when it was read. */
  size(file: string) {
    return this.stamps.get(file)?.size ?? 0;
  }
  /** The size of all files that hold C/AL. */
  get bytes() {
    return this.paths().reduce((sum, file) => sum + this.size(file), 0);
  }
  get codePage() {
    return this.encoding;
  }
  /** The functions that subscribe to an event (DCL-041), wherever they are. */
  subscribers(type: string, id: number | undefined, name: string, event: string): FoundFunction[] {
    this.refresh();
    return this.lookup.subscribers(type, [id, name], event);
  }
  /** Files that are still to be read. */
  get waiting() {
    return this.reader.waiting;
  }
  get status(): IndexState {
    this.refresh();
    return {
      state: this.state,
      files: this.files.size,
      objects: this.lookup.count,
      failed: this.unreadable.size,
      waiting: this.waiting,
    };
  }
  get busy() {
    return this.walks > 0 || this.waiting > 0;
  }
  /** Every file is read, or the time is over. False when an answer may be incomplete. */
  async ready(wait = 0): Promise<boolean> {
    if (this.busy && wait > 0) {
      await this.settledWithin(wait);
    }
    return !this.busy && this.state !== 'stopped';
  }
  private settledWithin(milliseconds: number): Promise<void> {
    return new Promise((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        this.waiters = this.waiters.filter((waiter) => waiter !== finish);
        resolve();
      };
      const timer = setTimeout(finish, milliseconds);
      this.waiters.push(finish);
    });
  }

  // ---- documents in the editor

  /** Anything new in the documents is taken in, so that `generation` is right. */
  currentGeneration() {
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
  /** Unsaved text wins over the file. */
  private show(file: string) {
    this.generation++;
    this.lookup.replace(file, this.open.get(file)?.() ?? this.files.get(file));
  }

  // ---- files

  /** Looks through all folders for the files of `choice`. What is known stays until the new answer is there; files of the same size and time are not read again, unless `anew`. */
  async start(folders = this.folders, encoding = this.encoding, anew = false, choice = this.choice) {
    this.drop();
    if (anew || encoding !== this.encoding) {
      this.stamps.clear();
    }
    this.folders = folders;
    this.choice = choice;
    this.encoding = encoding;
    this.reader.encoding = encoding;
    this.state = folders.length ? 'reading' : 'none';
    const { run } = this;
    this.unseen = new Set(this.files.keys());
    this.unreadable.clear();
    this.links.clear();
    this.missing.clear();
    this.walks++;
    try {
      const kept = this.cache && !this.isCacheUsed && !anew ? loadCache(this.cache, this.program, encoding) : undefined;
      this.isCacheUsed = true;
      for (const folder of folders) {
        await this.walk(folder, run, kept);
      }
      if (run === this.run) {
        this.forgetUnseen();
      }
    } finally {
      this.walks--;
    }
    this.settle();
  }
  /** What lies in a folder that cannot be read now, as on a network that is away, stays known. */
  private forgetUnseen() {
    const away = [...this.unreadable].map((folder) => folder + sep);
    for (const file of this.unseen) {
      if (!this.choice.accepts(file) || !away.some((folder) => file.startsWith(folder))) {
        this.forget(file);
      }
    }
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
    this.reader.stop();
  }

  /** What was written, created or deleted. A folder comes as one change, whatever it holds. */
  async filesChanged(changes: { uri: string; deleted: boolean }[]) {
    const deleted = new Set<string>();
    const written: string[] = [];
    const { run } = this;
    for (const change of changes) {
      const file = fileOf(change.uri);
      if (file === change.uri || !this.covers(file)) {
        continue;
      }
      if (change.deleted) {
        deleted.add(file);
      } else {
        written.push(file);
      }
    }
    this.forgetDeleted(deleted);
    this.walks++;
    try {
      await Promise.all(written.map((file) => this.lookAt(file, run)));
    } finally {
      this.walks--;
      this.settle();
    }
  }
  /** Would this file be read if it were C/AL? */
  includes(file: string): boolean {
    return this.covers(file) && mayBeCal(file) && this.choice.accepts(file);
  }
  /** May this folder hold files that are read? */
  mayHold(folder: string): boolean {
    return this.covers(folder) && this.choice.mayHold(folder);
  }
  /** Is this file or folder in the workspace, and not hidden? */
  private covers(file: string) {
    return this.folders.some(
      (folder) => file === folder || (isInside(file, folder) && !file.slice(folder.length).split(sep).some(isHidden)),
    );
  }
  private forgetDeleted(deleted: Set<string>) {
    let mayBeFolders = false;
    for (const file of deleted) {
      if (this.files.has(file) || this.reader.isWanted(file)) {
        this.forget(file);
      } else {
        this.unreadable.delete(file);
        mayBeFolders = true;
      }
    }
    if (mayBeFolders) {
      this.forgetInside(deleted);
    }
  }
  /** One pass, however many names there are (Q-PER-4). */
  private forgetInside(folders: Set<string>) {
    for (const known of new Set([...this.files.keys(), ...this.reader.wantedFiles(), ...this.unreadable])) {
      for (const folder of foldersAround(known)) {
        if (folders.has(folder)) {
          this.forget(known);
          break;
        }
      }
    }
  }
  private async lookAt(file: string, run: number) {
    const stats = await fs.lstat(file).catch(() => undefined);
    if (run !== this.run) {
      return;
    }
    if (!stats) {
      this.forget(file); // gone again already
    } else if (stats.isDirectory()) {
      if (this.choice.mayHold(file)) {
        await this.walk(file, run);
      }
    } else if (stats.isFile() && this.includes(file)) {
      this.want(file, stats.size);
    }
  }

  /** Wants every file of a folder that is not known as it is now, neither here nor in the cache. */
  private async walk(folder: string, run: number, kept?: Promise<Map<string, Kept>>): Promise<void> {
    const all = await listFiles(folder, {
      isWanted: () => run === this.run,
      mayHold: (inner) => this.choice.mayHold(inner),
      failed: (unreadable, error) => this.folderFailed(unreadable, error),
      linkFound: (link) => this.links.add(link),
    });
    if (!all) {
      return;
    }
    const files = all.filter((file) => this.choice.accepts(file));
    // The cache first: a file may change while it is loaded, and an older size and time would make its old contents count (C14).
    const known = await kept;
    for (let i = 0; i < files.length; i += STAT_BATCH) {
      const batch = files.slice(i, i + STAT_BATCH);
      const stats = await Promise.all(batch.map((file) => fs.stat(file).catch(() => undefined)));
      if (run !== this.run) {
        return;
      }
      batch.forEach((file, n) => {
        this.wantIfNew(file, stats[n], known?.get(file));
      });
    }
  }
  /** A folder that was just deleted is no failure, unless it is one of the workspace itself. */
  private folderFailed(folder: string, error: unknown) {
    const isGone = (error as NodeJS.ErrnoException).code === 'ENOENT' && !hasUnreadableName(folder);
    if (!isGone || this.folders.includes(folder)) {
      this.unreadable.add(folder);
    } else {
      this.missing.add(folder);
    }
  }
  private wantIfNew(file: string, stats: Stats | undefined, kept: Kept | undefined) {
    if (stats && isSame(this.stamps.get(file), stats)) {
      this.unseen.delete(file);
    } else if (stats && kept && isSame(kept, stats) && !this.stamps.has(file) && !this.reader.isWanted(file)) {
      this.takeKept(file, kept);
    } else {
      this.want(file, stats?.size);
    }
  }
  private takeKept(file: string, { size, time, objects }: Kept) {
    this.unseen.delete(file);
    this.stamps.set(file, { size, time });
    if (objects) {
      this.files.set(file, objects);
      this.show(file);
    } else if (this.files.delete(file)) {
      this.stale.add(file);
    }
  }
  private want(file: string, size?: number) {
    this.unseen.delete(file);
    this.missing.delete(file);
    this.stamps.delete(file);
    this.reader.want(file, size);
  }
  private forget(file: string) {
    this.reader.forget(file);
    this.missing.delete(file);
    const wasUnreadable = this.unreadable.delete(file);
    this.stamps.delete(file);
    const wasCal = this.files.delete(file);
    if (wasCal) {
      this.stale.add(file);
    }
    if (wasCal || wasUnreadable) {
      this.fileGeneration++;
    }
  }
  private fileRead({ path, state, objects, stamp }: ReadFile) {
    if (state === 'read') {
      this.fileGeneration++;
      this.unreadable.delete(path);
      if (stamp) {
        this.stamps.set(path, stamp);
      }
      this.readSinceSaved++;
      this.files.set(path, objects);
      this.show(path);
      return;
    }
    this.forget(path);
    if (state === 'gone') {
      this.missing.add(path);
    }
    if (state === 'other' && stamp) {
      this.stamps.set(path, stamp);
    }
    if (state === 'failed' || (state === 'gone' && hasUnreadableName(path))) {
      this.fileGeneration++;
      this.unreadable.add(path);
    }
  }
  private settle() {
    if (!this.busy) {
      if (this.state === 'reading') {
        this.state = 'ready';
      }
      void this.saveCache();
      for (const finish of this.waiters.splice(0)) {
        finish();
      }
    }
    this.changed();
  }
  /** Writes the cache when much has changed. A file that is missing in it is only read again. */
  private async saveCache() {
    const isMuch = this.readSinceSaved > Math.min(MANY_FILES, this.stamps.size / MANY_ONE_OF);
    if (!this.cache || this.isSaving || this.state !== 'ready' || !isMuch) {
      return;
    }
    this.isSaving = true;
    this.readSinceSaved = 0;
    const all = [...this.stamps].map(([file, stamp]): [string, Kept] => [
      file,
      { ...stamp, objects: this.files.get(file) },
    ]);
    try {
      await saveCache(this.cache, this.program, this.encoding, all);
    } catch {
      /* the next session reads everything */
    } finally {
      this.isSaving = false;
    }
  }
}
