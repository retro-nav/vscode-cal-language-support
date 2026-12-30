import type { CancellationToken, Location } from 'vscode-languageserver/node';
import { uriOf } from './find.ts';
import { DECLARED, fileOf, IN_ATTRIBUTE, IN_EVENT_HANDLER, type Search, TEMPORARY, type Uses } from '@cal/workspace';
import { searchFiles } from './uses-in-files.ts';
import type { OpenDocument } from '../session/open-document.ts';
import { longWork } from '../session/progress.ts';
import { MAX_WAIT_MS, type Session } from '../session/session.ts';

export interface WorkspaceUse {
  location: Location;
  file: string;
  declares: boolean;
  /** The record is temporary, so the database stays as it is. */
  isTemporary: boolean;
  /** Only said where rows are wanted, like the next. */
  isInAttribute: boolean;
  isInEventHandler: boolean;
  word?: string;
  row?: string;
}
interface Task {
  search: Omit<Search, 'open'>;
  /** For the progress in the editor. */
  title: string;
  token: CancellationToken;
}

/** Of what could not be read, in the log. */
const MOST_NAMED = 20;

/** Looks in the whole workspace, what is open first, and says when the list is not complete. */
export async function findInWorkspace(
  session: Session,
  asked: OpenDocument | undefined,
  { search, title, token }: Task,
): Promise<WorkspaceUse[]> {
  const { connection, index } = session;
  // Texts that are open go along as they are now: somebody may go on typing (Q-PER-4).
  const openFiles = filesInOrder(session, asked);
  const open = new Map([...openFiles].map(([file, document]) => [file, document.doc.text]));
  const isIndexReady = await index.ready(MAX_WAIT_MS);
  const progress = longWork(connection, title, session.support.progress, session.patience);
  const { uses, failed } = await searchFiles(
    session,
    index,
    { ...search, open },
    { stopped: () => token.isCancellationRequested || progress.stopped(), progress: progress.report },
  ).finally(() => progress.done());
  const gap = describeGap({
    unread: failed + index.status.failed,
    isStopped: progress.stopped(),
    isIndexMissing: !isIndexReady && session.localFolders().length > 0,
  });
  for (const path of index.unread().slice(0, MOST_NAMED)) {
    connection.console.warn(`Not searched: ${path}: it could not be read`);
  }
  if (gap) {
    connection.window.showInformationMessage(`C/AL: This list is not complete: ${gap}.`);
  }
  return sortUses(uses, [...openFiles.keys()]).flatMap(({ file, places }) =>
    places.map((place) => toWorkspaceUse(file, openFiles.get(file)?.uri ?? uriOf(file), place)),
  );
}

/** The open files, the one that was asked in first. */
export function filesInOrder({ documents }: Session, asked?: OpenDocument): Map<string, OpenDocument> {
  const askedFile = asked && fileOf(asked.uri);
  const others = [...documents.values()]
    .filter(({ uri }) => uri.startsWith('file:') && fileOf(uri) !== askedFile)
    .sort((a, b) => (a.uri < b.uri ? -1 : 1));
  return new Map([...(asked ? [asked] : []), ...others].map((document) => [fileOf(document.uri), document]));
}

function sortUses(uses: Uses[], filesFirst: string[]): Uses[] {
  const ranks = new Map(filesFirst.map((file, rank) => [file, rank]));
  const rankOf = (file: string) => ranks.get(file) ?? filesFirst.length;
  return uses
    .map(({ file, places }) => ({ file, places: places.toSorted((a, b) => a[0] - b[0] || a[1] - b[1]) }))
    .sort((a, b) => rankOf(a.file) - rankOf(b.file) || (a.file < b.file ? -1 : 1));
}

function toWorkspaceUse(file: string, uri: string, place: Uses['places'][number]): WorkspaceUse {
  const [line, character, length, flags, word, row] = place;
  return {
    location: { uri, range: { start: { line, character }, end: { line, character: character + length } } },
    file,
    declares: (flags & DECLARED) !== 0,
    isTemporary: (flags & TEMPORARY) !== 0,
    isInAttribute: (flags & IN_ATTRIBUTE) !== 0,
    isInEventHandler: (flags & IN_EVENT_HANDLER) !== 0,
    word,
    row,
  };
}

function describeGap(gap: { unread: number; isStopped: boolean; isIndexMissing: boolean }): string | undefined {
  if (gap.unread) {
    return `${gap.unread} ${gap.unread === 1 ? 'file' : 'files'} could not be searched; the output C/AL says why`;
  }
  if (gap.isStopped) {
    return 'the search was stopped';
  }
  return gap.isIndexMissing ? 'the workspace has not been read completely' : undefined;
}
