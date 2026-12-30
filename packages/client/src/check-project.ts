import * as vscode from 'vscode';
import type { LanguageClient } from 'vscode-languageclient/node';

interface CheckSummary {
  check: number;
  folder?: string;
  files: number;
  isNew: { error: number; warning: number; hint: number };
  hidden: number;
  accepted: number;
  unneeded: number;
  failed: number;
  isOutdated: boolean;
  hasRules: boolean;
  isSearchingUnused: boolean;
}
type CheckAnswer =
  { outcome: 'checked'; summary: CheckSummary } | { outcome: 'stopped' } | { outcome: 'notAble'; reason: string };
type UnusedNews =
  { outcome: 'found'; check: number; isNew: number; unneeded: number } | { outcome: 'notAble'; reason: string };
type ChangeAnswer =
  { outcome: 'changed'; before: number; after: number; unseen: number } | { outcome: 'notAble'; reason: string };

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
  await follow(client, choice, summary.check);
}

/** The search for unused code is over, after the check: only who can do something about it is told. */
export async function tellAboutUnused(client: LanguageClient, news: UnusedNews) {
  if (news.outcome === 'notAble') {
    void vscode.window.showWarningMessage(`C/AL: Nothing can be called unused. ${news.reason}`);
    return;
  }
  const { check, isNew, unneeded } = news;
  if (!isNew && !unneeded) {
    return;
  }
  const words = [
    isNew && `${counted(isNew, 'thing')} that nothing in this project uses ${isNew === 1 ? 'is' : 'are'} new.`,
    unneeded && `${counted(unneeded, 'accepted one is', 'accepted ones are')} used now, or gone.`,
  ];
  const choice = await vscode.window.showInformationMessage(
    `C/AL: ${words.filter(Boolean).join(' ')}`,
    ...(isNew ? [SHOW, ACCEPT] : []),
    ...(unneeded ? [UPDATE] : []),
  );
  await follow(client, choice, check);
}

async function follow(client: LanguageClient, choice: string | undefined, check: number) {
  if (choice === SHOW) {
    await vscode.commands.executeCommand('workbench.actions.view.problems');
  } else if (choice === AGAIN) {
    await checkProject(client);
  } else if (choice) {
    await changeBaseline(client, { change: choice === ACCEPT ? 'accept' : 'update', check });
  }
}

function wordsFor(summary: CheckSummary): string {
  const { folder, files, isNew, hidden, accepted, unneeded, failed, isOutdated, hasRules, isSearchingUnused } = summary;
  const found = newOnes(summary)
    ? `${counted(isNew.error, 'error')}, ${counted(isNew.warning, 'warning')} and ${counted(isNew.hint, 'hint')} are new.`
    : 'Nothing new.';
  return [
    `C/AL: ${counted(files, 'file')} checked${folder ? ` in ${folder}` : ''}. ${found}`,
    hidden && `Not shown here, because cal.problems.off names them: ${hidden}.`,
    accepted && `The baseline accepts ${accepted}.`,
    unneeded && `${counted(unneeded, 'accepted one is', 'accepted ones are')} not found any more.`,
    failed && `${counted(failed, 'file')} could not be checked; the output C/AL says why.`,
    isOutdated && 'Files changed meanwhile, so check again.',
    hasUnsaved() && 'Only saved files are checked, and some are not saved.',
    isSearchingUnused && 'Code that nothing uses is still searched for, and appears later.',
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

const hasUnsaved = () =>
  vscode.workspace.textDocuments.some(
    ({ isDirty, languageId }) => isDirty && ['cal', 'json', 'jsonc'].includes(languageId),
  );

async function changeBaseline(client: LanguageClient, wanted: { change: 'accept' | 'update'; check: number }) {
  const answer = await client.sendRequest<ChangeAnswer>('cal/baseline/change', wanted);
  if (answer.outcome !== 'changed') {
    const reason = answer.outcome === 'notAble' ? answer.reason : 'It was stopped.';
    void vscode.window.showWarningMessage(`C/AL: The baseline was not changed. ${reason}`);
    return;
  }
  const { before, after, unseen } = answer;
  const found = unseen ? ` Among them is code that nothing uses, which was found only now: ${unseen}.` : '';
  void vscode.window.showInformationMessage(
    `C/AL: cal-baseline.json accepts ${counted(after, 'finding')} now, and ${before} before.${found}`,
  );
}
