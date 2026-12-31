import * as vscode from 'vscode';
import type { LanguageClient } from 'vscode-languageclient/node';
import { ask } from './server.ts';
import { otherOwners } from './other-owners.ts';

/** Everything needed to help somebody, without source code, names or paths (F-WSP-13). */
export async function reportProblem(context: vscode.ExtensionContext, client: LanguageClient) {
  const document = vscode.window.activeTextEditor?.document;
  const editor = vscode.workspace.getConfiguration('editor', document);
  const report = {
    extension: context.extension.packageJSON.version,
    vscode: vscode.version,
    platform: `${process.platform} ${process.arch}`,
    server: client.isRunning() ? 'running' : 'not running',
    file: document && describeFile(document),
    otherExtensionsForCal: otherOwners(context).map((extension) => extension.id),
    settings: {
      theme: vscode.workspace.getConfiguration('workbench').get('colorTheme'),
      folding: editor.get('folding'),
      foldingStrategy: editor.get('foldingStrategy'),
      cal: vscode.workspace.getConfiguration('cal'),
    },
    state: client.isRunning() ? await ask(client, 'cal/state') : undefined,
  };
  const content = JSON.stringify(report, null, 2);
  await vscode.env.clipboard.writeText(content);
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ language: 'json', content }));
  void vscode.window.showInformationMessage(
    'Copied. It contains no source code: please read it, then paste it into your report.',
  );
}

const describeFile = (document: vscode.TextDocument) => ({
  language: document.languageId,
  extension: /\.[^./\\]*$/.exec(document.uri.path)?.[0],
  scheme: document.uri.scheme,
  encoding: document.encoding,
  lineEnding: document.eol === vscode.EndOfLine.LF ? 'LF' : 'CRLF',
  lines: document.lineCount,
});
