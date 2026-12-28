import { type Dirent, promises as fs } from 'node:fs';
import { join } from 'node:path';
import { isHidden, mayBeCal, normalized } from './paths.ts';

export interface ListingEvents {
  /** False when nobody needs the list any more. */
  isWanted(): boolean;
  /** This folder could not be read; the others are. */
  failed(folder: string, error: unknown): void;
}

/** The files of a folder and all folders in it that may be C/AL; undefined when nobody needs them any more. */
export async function listFiles(root: string, events: ListingEvents): Promise<string[] | undefined> {
  const folders = [root];
  const files: string[] = [];
  for (let folder = folders.pop(); folder !== undefined; folder = folders.pop()) {
    const entries = await entriesOf(folder, events);
    if (!entries) {
      continue;
    }
    if (!events.isWanted()) {
      return undefined;
    }
    for (const entry of entries) {
      addEntry(join(folder, entry.name), entry, { folders, files });
    }
  }
  return files;
}

/** Links are not followed: they may lead in circles. */
function addEntry(path: string, entry: Dirent, { folders, files }: { folders: string[]; files: string[] }) {
  if (isHidden(entry.name)) {
    return;
  }
  if (entry.isDirectory()) {
    folders.push(normalized(path));
  } else if (entry.isFile() && mayBeCal(entry.name)) {
    files.push(normalized(path));
  }
}

async function entriesOf(folder: string, events: ListingEvents): Promise<Dirent[] | undefined> {
  try {
    return await fs.readdir(folder, { withFileTypes: true });
  } catch (error) {
    if (events.isWanted()) {
      events.failed(folder, error);
    }
    return undefined;
  }
}
