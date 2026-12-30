import * as vscode from 'vscode';
import { type Detected, detectEncoding, looksLikeCal } from '@cal/core';

/** So many lines are enough to see that a file is C/AL. */
const FIRST_LINES = 20;
/** Such a file is plain text to VS Code until its first line was read. */
const WAS_PLAIN_TEXT = /\.(?:txt|nav)$/i;
const VSCODE_MAY_REOPEN_MS = 5000;
const LOOK_AGAIN_MS = 250;
const ALWAYS_IN_WORKSPACE = 'Always in This Workspace';

/** Documents that the user was asked about; nobody is asked twice. */
const asked = new Set<string>();
/** The encoding that each document had when it was last checked. */
const checkedEncodings = new Map<string, string>();

/** What the rule file of the project says; it counts before the setting (F-RUL-2). */
let projectEncoding: string | undefined;

export async function useProjectEncoding(encoding: string | undefined, log: vscode.LogOutputChannel) {
  if (encoding !== projectEncoding) {
    projectEncoding = encoding;
    asked.clear(); // what was asked before may be decided now
    await Promise.all(vscode.workspace.textDocuments.map((document) => documentOpened(document, log)));
  }
}

/** `.txt` and `.nav` belong to others too: such a file is ours only when its first line says so (F-WSP-3). */
export async function documentOpened(document: vscode.TextDocument, log: vscode.LogOutputChannel) {
  const warn = (error: unknown) => log.warn(`${document.uri.path.split('/').pop()}: ${error}`);
  try {
    if (isUnmarkedCal(document)) {
      await vscode.languages.setTextDocumentLanguage(document, 'cal'); // opens it again, as C/AL
    } else if (document.languageId === 'cal') {
      if (WAS_PLAIN_TEXT.test(document.uri.path)) {
        checkAfterVsCode(document.uri).catch(warn);
      }
      await checkEncoding(document, false);
    }
  } catch (error) {
    warn(error);
  }
}

const isUnmarkedCal = (document: vscode.TextDocument) =>
  document.languageId === 'plaintext' &&
  WAS_PLAIN_TEXT.test(document.uri.path) &&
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
  checkedEncodings.set(key, document.encoding);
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
  if (asked.has(key)) {
    return; // meanwhile, by another check
  }
  asked.add(key);
  await askToReopen(document, detected);
}

/** How a file is written, by its bytes and what the project or the user says. */
export const encodingOf = async (uri: vscode.Uri): Promise<Detected> =>
  detectEncoding(await vscode.workspace.fs.readFile(uri), configuredEncoding(uri));

function configuredEncoding(uri: vscode.Uri): string | undefined {
  const configured = projectEncoding ?? vscode.workspace.getConfiguration('cal', uri).get<string>('encoding');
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

/**
 * When a `.txt` becomes C/AL, VS Code opens it again in its own setting for C/AL, sometimes only after we have looked at it, and the last one
 * wins (A10). Any other encoding that comes later is the user's own choice.
 */
async function checkAfterVsCode(uri: vscode.Uri) {
  const end = Date.now() + VSCODE_MAY_REOPEN_MS;
  while (Date.now() < end) {
    await new Promise((next) => setTimeout(next, LOOK_AGAIN_MS));
    const document = vscode.workspace.textDocuments.find((open) => open.uri.toString() === uri.toString());
    if (!document || document.isDirty) {
      return;
    }
    const usual = vscode.workspace.getConfiguration('files', { uri, languageId: 'cal' }).get<string>('encoding');
    if (document.encoding === usual && checkedEncodings.get(uri.toString()) !== usual) {
      await checkEncoding(document, false);
      return;
    }
  }
}

const reopen = (document: vscode.TextDocument, { encoding }: Detected) =>
  vscode.workspace.openTextDocument(document.uri, { encoding });
