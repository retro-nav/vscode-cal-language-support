import { uriOf } from '@cal/workspace';
import {
  type AnnotatedTextEdit,
  type CancellationToken,
  type ChangeAnnotation,
  LSPErrorCodes,
  type PrepareRenameResult,
  type RenameParams,
  ResponseError,
  TextDocumentEdit,
  type WorkspaceEdit,
} from 'vscode-languageserver/node';
import { type FileEdits, RenameRefused, type Renamed, rename, targetOf } from '../search/rename.ts';
import type { Session } from '../session/session.ts';
import type { TextPlace } from '../session/workbench.ts';

const ANNOTATION = 'rename';
/** So many names of files fit into the preview. */
const SHOWN_FILES = 5;

/** F-REF-1. The user sees every change before it is made. */
export function registerRename(session: Session) {
  const { connection } = session;
  connection.onPrepareRename((place, token) => explained(() => prepare(session, place, token)));
  connection.onRenameRequest((params, token) => explained(() => renameEverywhere(session, params, token)));
}

/** The editor shows the message of the error beside the name. */
async function explained<T>(work: () => Promise<T>): Promise<T | ResponseError> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof RenameRefused) {
      return new ResponseError(LSPErrorCodes.RequestFailed, error.message);
    }
    throw error;
  }
}

async function prepare(
  session: Session,
  place: TextPlace,
  token: CancellationToken,
): Promise<PrepareRenameResult | null> {
  const found = await session.nameAt(place, token);
  if (!found) {
    return null;
  }
  const { document, name } = found;
  const { name: placeholder } = targetOf(session, document, name);
  return { range: document.range(name.start, name.end), placeholder };
}

async function renameEverywhere(
  session: Session,
  { newName, ...place }: RenameParams,
  token: CancellationToken,
): Promise<WorkspaceEdit | null> {
  const found = await session.nameAt(place, token);
  if (!found) {
    return null;
  }
  const versions = new Map([...session.documents.values()].map((document) => [document, document.version]));
  const to = newName.trim().replace(/^"(.*)"$/, '$1');
  const renamed = await rename(session, { ...found, to, token });
  if (renamed.files.some(({ document }) => document && document.version !== versions.get(document))) {
    throw new RenameRefused('The text has changed during the search. Please rename again.');
  }
  return toWorkspaceEdit(renamed, session.support.confirmsChanges);
}

function toWorkspaceEdit(renamed: Renamed, isAnnotated: boolean): WorkspaceEdit {
  const documentChanges = renamed.files.map((file) => toDocumentEdit(file, isAnnotated));
  return isAnnotated
    ? { documentChanges, changeAnnotations: { [ANNOTATION]: annotation(renamed) } }
    : { documentChanges };
}

function toDocumentEdit({ file, document, lines, edits }: FileEdits, isAnnotated: boolean): TextDocumentEdit {
  return TextDocumentEdit.create(
    { uri: document?.uri ?? uriOf(file), version: document?.version ?? null },
    edits.map(({ start, end, text }): AnnotatedTextEdit | { range: AnnotatedTextEdit['range']; newText: string } => ({
      range: { start: lines.position(start), end: lines.position(end) },
      newText: text,
      ...(isAnnotated && { annotationId: ANNOTATION }),
    })),
  );
}

/** RES-021: nobody can find names in texts. */
function annotation({ from, to, unknown, doubtful, damaged }: Renamed): ChangeAnnotation {
  const warnings = ['Names inside texts, as in SETVIEW or a RecordRef, are not found.'];
  if (unknown) {
    warnings.push(`Places with '${from}' whose meaning is not known, and that stay as they are: ${unknown}.`);
  }
  if (doubtful) {
    warnings.push(`Places that change, and might mean another '${from}': ${doubtful}.`);
  }
  if (damaged.length) {
    const others = damaged.length > SHOWN_FILES ? ` and ${damaged.length - SHOWN_FILES} more` : '';
    const names = damaged.slice(0, SHOWN_FILES).join(', ');
    warnings.push(`Files with syntax errors, which may use this name and stay as they are: ${names}${others}.`);
  }
  return { label: `Rename '${from}' to '${to}'`, description: warnings.join(' '), needsConfirmation: true };
}
