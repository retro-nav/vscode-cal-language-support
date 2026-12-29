import { declarations, pack } from '@cal/core';
import { OpenDocument } from '../session/open-document.ts';
import type { Session } from '../session/session.ts';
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
    publishProblems(session, document);
    session.problemSearch.documentChanged(uri);
    session.deletedObjects.schedule();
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
    session.deletedObjects.schedule();
    // At once: outline and folding of a large object, which the editor asks for next, would delay it.
    publishProblems(session, document);
    session.problemSearch.documentChanged(uri);
  });
  connection.onDidCloseTextDocument(({ textDocument: { uri } }) => {
    documents.delete(uri);
    session.index.closed(uri);
    session.problemSearch.documentChanged();
    void connection.sendDiagnostics({ uri, diagnostics: session.deletedObjects.marksIn(uri) });
  });
  // Only the editor asks this. What a branch switch deletes is seen by watching files, and marks nothing (F-WSP-11).
  connection.workspace.onWillDeleteFiles(({ files }) => {
    session.deletedObjects.filesWillGo(files.map(({ uri }) => uri));
    return null;
  });
}
