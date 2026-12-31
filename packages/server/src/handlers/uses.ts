import { RECORD_CALLS, callsOn, identity, isShared, matchingWords, spellings } from '@cal/core';
import {
  type CancellationToken,
  type DocumentHighlight,
  DocumentHighlightKind,
  type Location,
  type ReferenceParams,
} from 'vscode-languageserver/node';
import { answerExtension } from '../messages.ts';
import type { RecordCall, RecordCallsAnswer } from '../protocol.ts';
import { tableMeantAt, titleOf } from '../search/find.ts';
import type { Session } from '../session/session.ts';
import { type WorkspaceUse, findInWorkspace } from '../search/workspace-search.ts';
import type { TextPlace } from '../session/workbench.ts';

/** Every use of a name: in the object, in the workspace, and calls on a table. */
export function registerUses(session: Session) {
  const { connection } = session;
  connection.onReferences((params, token) => findReferences(session, params, token));
  connection.onDocumentHighlight((place, token) => findOccurrences(session, place, token));
  answerExtension(connection, 'cal/recordCalls', ({ uri, position }, token) =>
    findRecordCalls(session, { textDocument: { uri }, position }, token),
  );
}

async function findReferences(
  session: Session,
  { context: { includeDeclaration }, ...place }: ReferenceParams,
  token: CancellationToken,
): Promise<Location[]> {
  const found = await session.nameAt(place, token);
  const wanted = found && identity(found.name);
  if (!found || wanted === undefined) {
    return [];
  }
  const { document, name } = found;
  const words = spellings(name);
  if (typeof wanted === 'string' && isShared(name)) {
    const uses = await findInWorkspace(session, document, {
      search: { identity: wanted, words },
      title: 'Looking for uses',
      token,
    });
    return uses.filter((use) => !use.declares || includeDeclaration).map((use) => use.location);
  }
  const uses = await session.collect(document, document.meanings(session.index).uses(wanted, words), token);
  if (!uses) {
    if (!token.isCancellationRequested) {
      session.connection.window.showInformationMessage(
        'C/AL: The text has changed during the search. Please search again.',
      );
    }
    return [];
  }
  return uses
    .filter((use) => !use.declares || includeDeclaration)
    .sort((a, b) => a.start - b.start)
    .map(({ start, end }) => ({ uri: document.uri, range: document.range(start, end) }));
}

/** An empty list says that there is none: without an answer the editor would mark every word that looks the same. */
async function findOccurrences(
  session: Session,
  { textDocument, position }: TextPlace,
  token: CancellationToken,
): Promise<DocumentHighlight[]> {
  const document = session.documents.get(textDocument.uri);
  if (!document) {
    return [];
  }
  const offset = document.offset(position);
  const pairedWords = matchingWords(document.doc, offset);
  if (pairedWords) {
    return pairedWords.map(({ start, node }) => ({
      range: document.range(start, start + node.width),
      kind: DocumentHighlightKind.Text,
    }));
  }
  const meanings = document.meanings(session.index);
  const name = meanings.at(offset);
  const uses = name && (await session.collect(document, meanings.same(name), token));
  return (uses ?? []).map((use) => ({ range: document.range(use.start, use.end), kind: highlightKind(use) }));
}

function highlightKind({ declares, writes }: { declares?: boolean; writes?: boolean }): DocumentHighlightKind {
  if (declares) {
    return DocumentHighlightKind.Text;
  }
  return writes ? DocumentHighlightKind.Write : DocumentHighlightKind.Read;
}

/** Who inserts, modifies, deletes or reads the table at the cursor (F-NAV-11). */
async function findRecordCalls(
  session: Session,
  place: TextPlace,
  token: CancellationToken,
): Promise<RecordCallsAnswer | null> {
  const named = await session.nameAt(place, token);
  const document = session.documents.get(place.textDocument.uri);
  if (!document) {
    return null;
  }
  const { index } = session;
  const table = tableMeantAt(named?.name, session.objectAt(document, document.offset(place.position)), index);
  if (!table) {
    return null;
  }
  const calls = await findInWorkspace(session, document, {
    search: { ...callsOn(table), number: table, rows: true },
    title: 'Looking for calls',
    token,
  });
  const known = index.object('Table', table);
  return {
    table: known ? titleOf(known) : `Table ${table}`,
    calls: calls.flatMap((call) => describeCall(session, call)),
  };
}

function describeCall({ index }: Session, call: WorkspaceUse): RecordCall[] {
  const { location, file, word = '', row = '', isTemporary, isInEventHandler } = call;
  const { object, function: inside } = index.around(file, location.range.start.line);
  const name = word.replaceAll('"', '').toUpperCase();
  const does = RECORD_CALLS.get(name);
  if (!does) {
    return [];
  }
  return [
    {
      place: location,
      name,
      does,
      row,
      temporary: isTemporary,
      object: object ? titleOf(object) : '',
      function: isInEventHandler ? undefined : inside?.name,
    },
  ];
}
