import * as vscode from 'vscode';
import type { LanguageClient } from 'vscode-languageclient/node';
import { type Place, openPlace, relativePath } from './places.ts';

interface RecordCall {
  place: Place;
  name: string;
  does: string;
  row: string;
  temporary: boolean;
  object: string;
  function?: string;
}
interface RecordCallsAnswer {
  table: string;
  calls: RecordCall[];
}
type CallItem = vscode.QuickPickItem & { place?: Place };

const GROUPS = [
  { does: 'insert', title: 'Insert' },
  { does: 'modify', title: 'Modify' },
  { does: 'rename', title: 'Rename' },
  { does: 'delete', title: 'Delete' },
  { does: 'read', title: 'Read' },
];

/** Who writes or reads the table at the cursor (F-NAV-11). Typing `temporary`, `insert` or a name narrows the list. */
export async function recordCalls(client: LanguageClient) {
  const editor = vscode.window.activeTextEditor;
  if (editor?.document.languageId !== 'cal') {
    void vscode.window.showInformationMessage('Open a C/AL file and put the cursor on a record or a table.');
    return;
  }
  const { line, character } = editor.selection.active;
  const answer = await client.sendRequest<RecordCallsAnswer | null>('cal/recordCalls', {
    uri: editor.document.uri.toString(),
    position: { line, character },
  });
  if (!answer) {
    void vscode.window.showInformationMessage(
      'There is no table here. Put the cursor on a record, a field or a table.',
    );
    return;
  }
  if (!answer.calls.length) {
    void vscode.window.showInformationMessage(`Nothing in this workspace writes or reads ${answer.table} in code.`);
    return;
  }
  pickCall(answer);
}

function pickCall({ table, calls }: RecordCallsAnswer) {
  const pick = vscode.window.createQuickPick<CallItem>();
  pick.title = `Who writes or reads ${table}`;
  pick.placeholder = 'Narrow by object, function, or: insert, modify, delete, read, temporary, database';
  pick.matchOnDescription = true;
  pick.matchOnDetail = true;
  pick.items = GROUPS.flatMap(({ does, title }) =>
    groupItems(
      title,
      calls.filter((call) => call.does === does),
    ),
  );
  pick.onDidAccept(async () => {
    const place = pick.selectedItems[0]?.place;
    if (place) {
      pick.hide();
      await openPlace(place);
    }
  });
  pick.onDidHide(() => pick.dispose());
  pick.show();
}

const groupItems = (title: string, calls: RecordCall[]): CallItem[] =>
  calls.length
    ? [{ label: `${title} (${calls.length})`, kind: vscode.QuickPickItemKind.Separator }, ...calls.map(callItem)]
    : [];

function callItem({ object, function: inside, place, temporary, does, row }: RecordCall): CallItem {
  const line = `${inside ? `${inside}, ` : ''}line ${place.range.start.line + 1}`;
  return {
    label: object || relativePath(place.uri),
    description: `${line} · ${temporary ? 'temporary' : 'database'} ${does}`,
    detail: row,
    place,
  };
}
