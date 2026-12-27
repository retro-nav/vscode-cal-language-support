import * as vscode from 'vscode';
import { LanguageClient, TransportKind } from 'vscode-languageclient/node';
import { detectEncoding, looksLikeCal } from '@cal/core';

let client: LanguageClient | undefined;
const asked = new Set<string>();

export async function activate(context: vscode.ExtensionContext) {
  const log = vscode.window.createOutputChannel('C/AL', { log: true });
  const module = context.asAbsolutePath('dist/server.js');
  client = new LanguageClient('cal', 'C/AL', { run: { module, transport: TransportKind.ipc }, debug: { module, transport: TransportKind.ipc } }, {
    documentSelector: [{ language: 'cal' }],
    outputChannel: log,
    initializationOptions: { problemsOff: vscode.workspace.getConfiguration('cal').get('problems.off') },
    synchronize: { configurationSection: 'cal' },
  });
  context.subscriptions.push(
    log, client,
    vscode.workspace.onDidOpenTextDocument(d => void opened(d, log)),
    vscode.commands.registerCommand('cal.reportProblem', () => reportProblem(context)),
    vscode.commands.registerCommand('cal.checkEncoding', async () => { const d = vscode.window.activeTextEditor?.document; if (d) { asked.delete(d.uri.toString()); await checkEncoding(d, true); } }),
  );
  await client.start();
  await Promise.all(vscode.workspace.textDocuments.map(d => opened(d, log)));
  void warnAboutOtherOwner(context);
}
export const deactivate = () => client?.stop();

/** `.txt` belongs to everybody: it is ours only when its first line says so (F-WSP-3). */
async function opened(document: vscode.TextDocument, log: vscode.LogOutputChannel) {
  try {
    if (document.languageId === 'plaintext' && /\.txt$/i.test(document.uri.path) && looksLikeCal(document.getText(new vscode.Range(0, 0, 20, 0)))) {
      await vscode.languages.setTextDocumentLanguage(document, 'cal'); // opens it again, as C/AL
      return;
    }
    if (document.languageId === 'cal') await checkEncoding(document, false);
  } catch (e) { log.warn(`${document.uri.path.split('/').pop()}: ${e}`); }
}

/** A wrong encoding garbles captions, and saving makes that permanent (F-WSP-2). Says so before anybody edits; never converts. */
async function checkEncoding(document: vscode.TextDocument, always: boolean) {
  const key = document.uri.toString();
  if (document.uri.scheme === 'untitled' || document.uri.scheme === 'git' || asked.has(key)) return;
  const configured = vscode.workspace.getConfiguration('cal', document).get<string>('encoding');
  const found = detectEncoding(await vscode.workspace.fs.readFile(document.uri), configured && configured !== 'auto' ? configured : undefined);
  if (found.ascii || found.encoding === document.encoding) {
    if (always) void vscode.window.showInformationMessage(`This file is read as ${document.encoding}${found.ascii ? '. It contains only characters that are the same in every encoding.' : ', which fits its contents.'}`);
    return;
  }
  asked.add(key);
  const reopen = `Reopen as ${found.encoding}`, remember = 'Always in This Workspace';
  const choices = vscode.workspace.workspaceFolders ? [reopen, remember] : [reopen];
  const answer = await vscode.window.showWarningMessage(
    `This C/AL file looks like ${found.encoding}, but was opened as ${document.encoding}. Accented letters are shown wrong, and saving would damage them.`, ...choices);
  if (!answer) return;
  if (document.isDirty) { void vscode.window.showWarningMessage('Undo or save your changes first: the file can only be read again without unsaved changes.'); asked.delete(key); return; }
  if (answer === remember) {
    const files = vscode.workspace.getConfiguration('files');
    await vscode.workspace.getConfiguration('files', { languageId: 'cal' }).update('encoding', found.encoding, vscode.ConfigurationTarget.Workspace, true);
    const extension = /\.txt$/i.test(document.uri.path) ? '*.txt' : '*.cal';
    await files.update('associations', { ...files.inspect<Record<string, string>>('associations')?.workspaceValue, [extension]: 'cal' }, vscode.ConfigurationTarget.Workspace);
  }
  await vscode.workspace.openTextDocument(document.uri, { encoding: found.encoding });
}

interface Languages { languages?: { id: string; extensions?: string[] }[] }
const otherOwners = (context: vscode.ExtensionContext) => vscode.extensions.all.filter(e =>
  e.id !== context.extension.id && (e.packageJSON?.contributes as Languages | undefined)?.languages?.some(l => l.extensions?.some(x => x.toLowerCase() === '.cal')));

async function warnAboutOtherOwner(context: vscode.ExtensionContext) {
  const others = otherOwners(context).map(e => e.packageJSON.displayName ?? e.id).join(', ');
  if (!others || context.globalState.get('otherOwner') === others) return;
  await context.globalState.update('otherOwner', others);
  void vscode.window.showWarningMessage(`${others} also claims .cal files. If C/AL features are missing, disable one of the two extensions.`);
}

/** Everything needed to help somebody, without source code, names or paths (F-WSP-13). */
async function reportProblem(context: vscode.ExtensionContext) {
  const d = vscode.window.activeTextEditor?.document;
  const editor = vscode.workspace.getConfiguration('editor', d);
  const report = {
    extension: context.extension.packageJSON.version, vscode: vscode.version, platform: `${process.platform} ${process.arch}`,
    server: client?.isRunning() ? 'running' : 'not running',
    file: d && { language: d.languageId, extension: /\.[^./\\]*$/.exec(d.uri.path)?.[0], scheme: d.uri.scheme, encoding: d.encoding, lineEnding: d.eol === vscode.EndOfLine.LF ? 'LF' : 'CRLF', lines: d.lineCount },
    otherExtensionsForCal: otherOwners(context).map(e => e.id),
    settings: { theme: vscode.workspace.getConfiguration('workbench').get('colorTheme'), folding: editor.get('folding'), foldingStrategy: editor.get('foldingStrategy'), cal: vscode.workspace.getConfiguration('cal') },
    openFiles: client?.isRunning() ? await client.sendRequest('cal/state') : [],
  };
  const text = JSON.stringify(report, null, 2);
  await vscode.env.clipboard.writeText(text);
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ language: 'json', content: text }));
  void vscode.window.showInformationMessage('Copied. It contains no source code: please read it, then paste it into your report.');
}
