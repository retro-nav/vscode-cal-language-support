import * as vscode from 'vscode';
import type { LanguageClient } from 'vscode-languageclient/node';

interface CreatedRuleFile {
  uri: string;
  isNew: boolean;
}

/** Writes `cal-rules.json` with every rule in it, and opens it; one that exists is only opened (F-RUL-3). */
export async function setUpRules(client: LanguageClient) {
  const created = await client.sendRequest<CreatedRuleFile | null>('cal/ruleFile/create');
  if (!created) {
    void vscode.window.showWarningMessage('Code rules belong to a project: open its folder first.');
    return;
  }
  const uri = vscode.Uri.parse(created.uri);
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri));
  if (!created.isNew) {
    void vscode.window.showInformationMessage('This project has its rule file already. Nothing was changed.');
  }
}
