import * as vscode from 'vscode';
import type { LanguageClient } from 'vscode-languageclient/node';

interface CheckSummary {
  files: number;
  isNew: { error: number; warning: number; hint: number };
  hidden: number;
  accepted: number;
  unneeded: number;
  failed: number;
  isOutdated: boolean;
  hasRules: boolean;
}
type CheckAnswer =
  { outcome: 'checked'; summary: CheckSummary } | { outcome: 'stopped' } | { outcome: 'notAble'; reason: string };
type ChangeAnswer = { outcome: 'changed'; before: number; after: number } | { outcome: 'notAble'; reason: string };

const SHOW = 'Show Problems';
const ACCEPT = 'Accept What Is New';
const UPDATE = 'Remove What Is Repaired';
const AGAIN = 'Check Again';

const counted = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const newOnes = ({ isNew }: CheckSummary) => isNew.error + isNew.warning + isNew.hint;

/** Finds in the whole project what the build server finds, and offers what the baseline can do about it (F-RUL-8). */
export async function checkProject(client: LanguageClient) {
  const answer = await client.sendRequest<CheckAnswer>('cal/project/check');
  if (answer.outcome === 'stopped') {
    void vscode.window.showInformationMessage('C/AL: The check was stopped.');
    return;
  }
  if (answer.outcome === 'notAble') {
    void vscode.window.showWarningMessage(`C/AL: The project cannot be checked. ${answer.reason}`);
    return;
  }
  const { summary } = answer;
  const choice = await vscode.window.showInformationMessage(wordsFor(summary), ...choicesFor(summary));
  if (choice === SHOW) {
    await vscode.commands.executeCommand('workbench.actions.view.problems');
  } else if (choice === AGAIN) {
    await checkProject(client);
  } else if (choice) {
    await changeBaseline(client, choice === ACCEPT ? 'accept' : 'update');
  }
}

function wordsFor(summary: CheckSummary): string {
  const { files, isNew, hidden, accepted, unneeded, failed, isOutdated, hasRules } = summary;
  const found = newOnes(summary)
    ? `${counted(isNew.error, 'error')}, ${counted(isNew.warning, 'warning')} and ${counted(isNew.hint, 'hint')} are new.`
    : 'Nothing new.';
  return [
    `C/AL: ${counted(files, 'file')} checked. ${found}`,
    hidden && `${hidden} of them are not shown, because cal.problems.off names them.`,
    accepted && `The baseline accepts ${accepted}.`,
    unneeded && `${counted(unneeded, 'accepted one is', 'accepted ones are')} not found any more.`,
    failed && `${counted(failed, 'file')} could not be checked; the output C/AL says why.`,
    isOutdated && 'Something changed meanwhile, so check again.',
    !hasRules && 'No code rule counts without cal-rules.json.',
  ]
    .filter(Boolean)
    .join(' ');
}

function choicesFor(summary: CheckSummary): string[] {
  const isCertain = !summary.failed && !summary.isOutdated;
  return [
    ...(newOnes(summary) > summary.hidden ? [SHOW] : []),
    ...(isCertain && newOnes(summary) ? [ACCEPT] : []),
    ...(isCertain && summary.unneeded ? [UPDATE] : []),
    ...(summary.isOutdated ? [AGAIN] : []),
  ];
}

async function changeBaseline(client: LanguageClient, change: 'accept' | 'update') {
  const isUnsaved = vscode.workspace.textDocuments.some(({ isDirty, languageId }) => isDirty && languageId === 'cal');
  if (isUnsaved) {
    void vscode.window.showWarningMessage(
      'C/AL: Save your files and check again first: the baseline has to fit what is saved.',
    );
    return;
  }
  const answer = await client.sendRequest<ChangeAnswer>('cal/baseline/change', { change });
  if (answer.outcome === 'notAble') {
    void vscode.window.showWarningMessage(`C/AL: The baseline was not changed. ${answer.reason}`);
    return;
  }
  const { before, after } = answer;
  void vscode.window.showInformationMessage(
    `C/AL: cal-baseline.json accepts ${counted(after, 'finding')} now, and ${before} before.`,
  );
}
