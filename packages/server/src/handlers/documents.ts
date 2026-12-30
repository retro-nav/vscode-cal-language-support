import { declarations, pack } from '@cal/core';
import { OpenDocument } from '../session/open-document.ts';
import type { Session } from '../session/session.ts';
import { fileOf } from '@cal/workspace';
import { publishProblems } from './problems.ts';

/** What the user opens, types and closes. */
export function registerDocuments(session: Session) {
  const { connection, documents } = session;
  connection.onDidOpenTextDocument(({ textDocument: { uri, text, version } }) => {
    const document = new OpenDocument(uri, text, version);
    documents.set(uri, document);
    if (session.isCurrentSource(uri)) {
      session.index.opened(uri, () => pack(declarations(document.doc), document.lines));
    }
    session.useCounts.documentOpened(document);
    if (documents.size > 1 && !session.index.declaredOnDisk(fileOf(uri))) {
      session.refresher.schedule(); // the others may name what it declares
    }
    session.deletedObjects.documentOpened(document);
    document.showProblems(session.projectCheck.problemsIn(document));
    document.unused = session.projectCheck.unusedIn(document);
    publishProblems(session, document);
    session.problemSearch.documentChanged(uri);
  });
  connection.onDidChangeTextDocument(({ textDocument: { uri, version }, contentChanges }) => {
    const document = documents.get(uri);
    if (!document) {
      return;
    }
    document.apply(contentChanges, version);
    session.index.edited(uri);
    if (documents.size > 1) {
      session.refresher.schedule();
    }
    session.deletedObjects.documentChanged(uri);
    // At once: outline and folding of a large object, which the editor asks for next, would delay it.
    publishProblems(session, document);
    session.problemSearch.documentChanged(uri);
  });
  connection.onDidCloseTextDocument(({ textDocument: { uri } }) => {
    const document = documents.get(uri);
    if (document) {
      session.useCounts.documentClosed(document);
    }
    documents.delete(uri);
    session.index.closed(uri);
    session.refresher.schedule();
    session.problemSearch.documentChanged();
    session.deletedObjects.documentClosed(uri);
    session.publishClosedFile(uri);
  });
  connection.onDidSaveTextDocument(({ textDocument: { uri } }) => {
    session.projectCheck.filesChanged([uri]);
    const document = documents.get(uri);
    if (document) {
      session.deletedObjects.documentSaved(document);
    }
  });
  // Only the editor says this. What a branch switch deletes is seen by watching files, and marks nothing (F-WSP-11).
  connection.workspace.onWillDeleteFiles(({ files }) => {
    session.deletedObjects.filesWillGo(files.map(({ uri }) => uri));
    return null;
  });
  connection.workspace.onDidDeleteFiles(({ files }) => {
    session.deletedObjects.filesAreGone(files.map(({ uri }) => uri));
  });
}
