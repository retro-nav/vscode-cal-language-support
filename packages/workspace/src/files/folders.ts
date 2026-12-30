import { type Dirent, promises as fs } from 'node:fs';
import { join } from 'node:path';
import { isHidden, mayBeCal, normalized } from './paths.ts';

export interface ListingEvents {
  /** False when nobody needs the list any more. */
  isWanted(): boolean;
  /** False for a folder that nobody needs to look into. */
  mayHold(folder: string): boolean;
  /** This folder could not be read; the others are. */
  failed(folder: string, error: unknown): void;
  /** A link is not followed: it may lead in circles. */
  linkFound(path: string): void;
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
      addEntry(join(folder, entry.name), entry, { folders, files, events });
    }
  }
  return files;
}

interface Listed {
  folders: string[];
  files: string[];
  events: ListingEvents;
}

function addEntry(path: string, entry: Dirent, { folders, files, events }: Listed) {
  if (isHidden(entry.name)) {
    return;
  }
  if (entry.isDirectory()) {
    const folder = normalized(path);
    if (events.mayHold(folder)) {
      folders.push(folder);
    }
  } else if (entry.isFile() && mayBeCal(entry.name)) {
    files.push(normalized(path));
  } else if (entry.isSymbolicLink()) {
    events.linkFound(path);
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
