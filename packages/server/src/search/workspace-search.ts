import type { CancellationToken, Location } from 'vscode-languageserver/node';
import { type Search, type Use, type UsesInFile, fileOf, uriOf } from '@cal/workspace';
import { compareTexts } from '@cal/core';
import { rangeOf } from './location.ts';
import { searchFiles } from './uses-in-files.ts';
import type { OpenDocument } from '../session/open-document.ts';
import { longWork } from '../session/progress.ts';
import { MAX_WAIT_MS, type Session } from '../session/session.ts';

export interface WorkspaceUse extends Use {
  location: Location;
  file: string;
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
  return sortUses(uses, [...openFiles.keys()]).flatMap(({ file, uses: inFile }) => {
    const uri = openFiles.get(file)?.uri ?? uriOf(file);
    return inFile.map((use) => ({ ...use, file, location: { uri, range: rangeOf(use) } }));
  });
}

/** The open files, the one that was asked in first. */
export function filesInOrder({ documents }: Session, asked?: OpenDocument): Map<string, OpenDocument> {
  const askedFile = asked && fileOf(asked.uri);
  const others = [...documents.values()]
    .filter(({ uri }) => uri.startsWith('file:') && fileOf(uri) !== askedFile)
    .sort((a, b) => (a.uri < b.uri ? -1 : 1));
  return new Map([...(asked ? [asked] : []), ...others].map((document) => [fileOf(document.uri), document]));
}

function sortUses(uses: UsesInFile[], filesFirst: string[]): UsesInFile[] {
  const ranks = new Map(filesFirst.map((file, rank) => [file, rank]));
  const rankOf = (file: string) => ranks.get(file) ?? filesFirst.length;
  return uses.toSorted((a, b) => rankOf(a.file) - rankOf(b.file) || compareTexts(a.file, b.file));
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
