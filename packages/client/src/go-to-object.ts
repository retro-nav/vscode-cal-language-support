import * as vscode from 'vscode';
import type { LanguageClient } from 'vscode-languageclient/node';
import { type Place, openPlace, relativePath } from './places.ts';

interface Target {
  title: string;
  location: Place;
}
interface ObjectsAnswer {
  complete: boolean;
  objects: Target[];
}
type TargetItem = vscode.QuickPickItem & { target: Target };

/** `t18`, `cod80`, `sales-post`: the server decides what fits, as it does for the symbol search (F-WSP-6). A key binding may bring the text along. */
export function goToObject(client: LanguageClient, query?: unknown) {
  const pick = vscode.window.createQuickPick<TargetItem>();
  pick.placeholder = 'Number or name: t18, cod80, page customer, sales-post';
  let lastRequest = 0;
  const show = async (text: string) => {
    const request = ++lastRequest;
    pick.busy = true;
    const answer = await client.sendRequest<ObjectsAnswer>('cal/objects', { query: text }).catch(() => undefined); // the list stays empty, and the next letter asks again
    if (request !== lastRequest) {
      return;
    }
    pick.busy = false;
    pick.title =
      answer && !answer.complete ? 'Go to Object: the workspace has not been read completely' : 'Go to Object';
    pick.items = answer?.objects.map(targetItem) ?? [];
  };
  pick.onDidChangeValue(show);
  pick.onDidAccept(async () => {
    const [chosen] = pick.selectedItems;
    if (!chosen) {
      return; // the answer is still on its way
    }
    pick.hide();
    const { uri, range } = chosen.target.location;
    await openPlace({ uri, range: { start: range.start, end: range.start } });
  });
  pick.onDidHide(() => {
    lastRequest++;
    pick.dispose();
  });
  pick.show();
  if (typeof query === 'string') {
    pick.value = query;
  }
  void show(pick.value);
}

const targetItem = (target: Target): TargetItem => ({
  label: target.title,
  description: relativePath(target.location.uri),
  alwaysShow: true,
  target,
});
