import * as vscode from 'vscode';
import { encode, knownEncodings } from '@cal/core';
import { encodingOf } from './encoding.ts';

/** A preview that waits longer than this was forgotten. */
const LONGEST_PREVIEW_MS = 30 * 60_000;

/**
 * VS Code would open the files of a rename in the encoding of its settings, and saving would damage every letter that is written in
 * another (FMT-060). So they are opened before it does, each in its own, and stay open until they are changed.
 */
export class FilesToRename implements vscode.Disposable {
  private readonly log: vscode.LogOutputChannel;
  private readonly encodings = new Map<string, string>();
  private readonly listeners: vscode.Disposable[];
  private forgetting: NodeJS.Timeout | undefined;

  constructor(log: vscode.LogOutputChannel) {
    this.log = log;
    this.listeners = [
      vscode.workspace.onDidChangeTextDocument(({ document }) => this.encodings.delete(document.uri.toString())),
      vscode.workspace.onDidCloseTextDocument(({ uri }) => this.openAgain(uri)),
    ];
  }

  /** Throws when a file cannot be changed without damage; then the editor shows why, and changes nothing. */
  async open(edit: vscode.WorkspaceEdit): Promise<void> {
    this.forget();
    const uris = edit.entries().map(([uri]) => uri);
    for (const [uri, edits] of edit.entries()) {
      await this.openOne(uri);
      requireLetters(uri, edits);
    }
    const lost = uris.find((uri) => !openDocument(uri));
    if (lost) {
      this.forget();
      throw new Error(`VS Code cannot hold ${uris.length} files open at once, so nothing is renamed.`);
    }
    this.forgetting = setTimeout(() => this.forget(), LONGEST_PREVIEW_MS);
  }

  dispose() {
    this.forget();
    for (const listener of this.listeners) {
      listener.dispose();
    }
  }

  private async openOne(uri: vscode.Uri) {
    const document = openDocument(uri);
    if (document?.isUntitled) {
      return;
    }
    const { encoding, ascii, certain } = await encodingOf(uri);
    if (!document) {
      this.encodings.set(uri.toString(), encoding);
      await vscode.workspace.openTextDocument(uri, { encoding });
    } else if (!ascii && certain && document.encoding !== encoding) {
      throw new Error(
        `${nameOf(uri)} is open as ${document.encoding}, but is written in ${encoding}. Reopen it first.`,
      );
    }
  }

  /** VS Code closes documents that no editor shows after a few minutes, also while the preview still waits. */
  private openAgain(uri: vscode.Uri) {
    const encoding = this.encodings.get(uri.toString());
    if (encoding) {
      vscode.workspace
        .openTextDocument(uri, { encoding })
        .then(undefined, (error) => this.log.warn(`${nameOf(uri)}: ${error}`));
    }
  }

  private forget() {
    clearTimeout(this.forgetting);
    this.encodings.clear();
  }
}

/** VS Code would save each letter that the encoding lacks as a question mark. Only here is known in which one a document will be saved. */
function requireLetters(uri: vscode.Uri, edits: vscode.TextEdit[]) {
  const encoding = openDocument(uri)?.encoding;
  if (!encoding || !knownEncodings.includes(encoding)) {
    return;
  }
  const encoded = encode(edits.map(({ newText }) => newText).join(''), encoding);
  if ('missing' in encoded) {
    throw new Error(`${nameOf(uri)} is open as ${encoding}, which has no ${encoded.missing.join(' ')}.`);
  }
}

const nameOf = ({ path }: vscode.Uri) => path.slice(path.lastIndexOf('/') + 1);

const openDocument = (uri: vscode.Uri) =>
  vscode.workspace.textDocuments.find((document) => document.uri.toString() === uri.toString());
