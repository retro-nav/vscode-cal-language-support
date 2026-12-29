import * as vscode from 'vscode';
import { type Detected, detectEncoding, looksLikeCal } from '@cal/core';

/** So many lines are enough to see that a file is C/AL. */
const FIRST_LINES = 20;
const ALWAYS_IN_WORKSPACE = 'Always in This Workspace';

/** Documents that the user was asked about; nobody is asked twice. */
const asked = new Set<string>();

/** `.txt` and `.nav` belong to others too: such a file is ours only when its first line says so (F-WSP-3). */
export async function documentOpened(document: vscode.TextDocument, log: vscode.LogOutputChannel) {
  try {
    if (isUnmarkedCal(document)) {
      await vscode.languages.setTextDocumentLanguage(document, 'cal'); // opens it again, as C/AL
    } else if (document.languageId === 'cal') {
      await checkEncoding(document, false);
    }
  } catch (error) {
    log.warn(`${document.uri.path.split('/').pop()}: ${error}`);
  }
}

const isUnmarkedCal = (document: vscode.TextDocument) =>
  document.languageId === 'plaintext' &&
  /\.(?:txt|nav)$/i.test(document.uri.path) &&
  looksLikeCal(document.getText(new vscode.Range(0, 0, FIRST_LINES, 0)));

/** The user wants to know, so there is always an answer. */
export async function checkAgain(document: vscode.TextDocument) {
  asked.delete(document.uri.toString());
  await checkEncoding(document, true);
}

/** A wrong encoding garbles captions, and saving makes that permanent (F-WSP-2). Says so before anybody edits; never converts. */
async function checkEncoding(document: vscode.TextDocument, isRequested: boolean) {
  const key = document.uri.toString();
  if (document.uri.scheme === 'untitled' || document.uri.scheme === 'git' || asked.has(key)) {
    return;
  }
  const configured = configuredEncoding(document.uri);
  const detected = await encodingOf(document.uri);
  if (detected.ascii || detected.encoding === document.encoding) {
    if (isRequested) {
      void vscode.window.showInformationMessage(fittingText(document, detected));
    }
    return;
  }
  if (configured === detected.encoding && !document.isDirty) {
    await reopen(document, detected); // the user has said how to read these files
    return;
  }
  // Both code pages give possible letters: silent, unless the letters are certainly broken because this is no UTF-8.
  if (!detected.certain && !isRequested && !document.encoding.startsWith('utf')) {
    return;
  }
  asked.add(key);
  await askToReopen(document, detected);
}

/** How a file is written, by its bytes and the user's setting. */
export const encodingOf = async (uri: vscode.Uri): Promise<Detected> =>
  detectEncoding(await vscode.workspace.fs.readFile(uri), configuredEncoding(uri));

function configuredEncoding(uri: vscode.Uri): string | undefined {
  const configured = vscode.workspace.getConfiguration('cal', uri).get<string>('encoding');
  return configured && configured !== 'auto' ? configured : undefined;
}

const fittingText = (document: vscode.TextDocument, { ascii }: Detected) =>
  `This file is read as ${document.encoding}${ascii ? '. It contains only characters that are the same in every encoding.' : ', which fits its contents.'}`;

async function askToReopen(document: vscode.TextDocument, detected: Detected) {
  const { encoding, certain } = detected;
  const reopenOnce = `Reopen as ${encoding}`;
  const choices = vscode.workspace.workspaceFolders ? [reopenOnce, ALWAYS_IN_WORKSPACE] : [reopenOnce];
  const answer = await vscode.window.showWarningMessage(
    certain
      ? `This C/AL file looks like ${encoding}, but was opened as ${document.encoding}. Accented letters are shown wrong, and saving would damage them.`
      : `This C/AL file was opened as ${document.encoding}. It may be ${encoding}, but its letters do not prove it. Do the accented letters look right?`,
    ...choices,
  );
  if (!answer) {
    return;
  }
  if (document.isDirty) {
    void vscode.window.showWarningMessage(
      'Undo or save your changes first: the file can only be read again without unsaved changes.',
    );
    asked.delete(document.uri.toString());
    return;
  }
  if (answer === ALWAYS_IN_WORKSPACE) {
    await rememberEncoding(detected);
  }
  await reopen(document, detected);
}

/** `.txt` and `.nav` files are plain text until their first line was read, so VS Code's own setting for C/AL comes too late for them. */
async function rememberEncoding({ encoding }: Detected) {
  const target = vscode.ConfigurationTarget.Workspace;
  if (!encoding.startsWith('utf')) {
    await vscode.workspace.getConfiguration('cal').update('encoding', encoding, target);
  }
  await vscode.workspace.getConfiguration('files', { languageId: 'cal' }).update('encoding', encoding, target, true);
}

const reopen = (document: vscode.TextDocument, { encoding }: Detected) =>
  vscode.workspace.openTextDocument(document.uri, { encoding });
