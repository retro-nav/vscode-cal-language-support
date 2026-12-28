import * as vscode from 'vscode';
import { LanguageClient, TransportKind } from 'vscode-languageclient/node';
import { detectEncoding, looksLikeCal } from '@cal/core';

let client: LanguageClient | undefined;
const asked = new Set<string>();

export async function activate(context: vscode.ExtensionContext) {
  const log = vscode.window.createOutputChannel('C/AL', { log: true });
  const module = context.asAbsolutePath('dist/server.js');
  client = new LanguageClient(
    'cal',
    'C/AL',
    { run: { module, transport: TransportKind.ipc }, debug: { module, transport: TransportKind.ipc } },
    {
      documentSelector: [{ language: 'cal' }],
      outputChannel: log,
      initializationOptions: {
        cache:
          context.storageUri?.scheme === 'file'
            ? vscode.Uri.joinPath(context.storageUri, 'declarations.bin').fsPath
            : undefined,
        problemsOff: vscode.workspace.getConfiguration('cal').get('problems.off'),
        encoding: vscode.workspace.getConfiguration('cal').get('encoding'),
        completeWorkspace: vscode.workspace.getConfiguration('cal').get('completeWorkspace'),
        hints: vscode.workspace.getConfiguration('cal').get('hints'),
        lenses: vscode.workspace.getConfiguration('cal').get('lenses'),
        numberRanges: vscode.workspace.getConfiguration('cal').get('numberRanges'),
      },
      synchronize: { configurationSection: 'cal' },
    },
  );
  context.subscriptions.push(
    log,
    client,
    vscode.workspace.onDidOpenTextDocument((d) => void opened(d, log)),
    vscode.commands.registerCommand('cal.readWorkspace', () => client?.sendRequest('cal/index/start')),
    vscode.commands.registerCommand('cal.goToObject', goToObject),
    vscode.commands.registerCommand('cal.showPlaces', showPlaces),
    vscode.commands.registerCommand('cal.recordCalls', recordCalls),
    vscode.commands.registerCommand('cal.reportProblem', () => reportProblem(context)),
    vscode.commands.registerCommand('cal.checkEncoding', async () => {
      const d = vscode.window.activeTextEditor?.document;
      if (d) {
        asked.delete(d.uri.toString());
        await checkEncoding(d, true);
      }
    }),
  );
  await client.start();
  await Promise.all(vscode.workspace.textDocuments.map((d) => opened(d, log)));
  void warnAboutOtherOwner(context);
}
export const deactivate = () => client?.stop();

interface Place {
  uri: string;
  range: { start: { line: number; character: number }; end: { line: number; character: number } };
}
/** What a lens leads to: one place is opened, several are listed. */
async function showPlaces(uri: string, from: { line: number; character: number }, places: Place[]) {
  const at = (p: { line: number; character: number }) => new vscode.Position(p.line, p.character);
  await vscode.commands.executeCommand(
    'editor.action.goToLocations',
    vscode.Uri.parse(uri),
    at(from),
    places.map(
      (p) => new vscode.Location(vscode.Uri.parse(p.uri), new vscode.Range(at(p.range.start), at(p.range.end))),
    ),
    'goto',
    'Nothing in this workspace',
  );
}
interface RecordCall {
  place: Place;
  name: string;
  does: string;
  row: string;
  temporary: boolean;
  object: string;
  function?: string;
}
const DOES = [
  ['insert', 'Insert'],
  ['modify', 'Modify'],
  ['rename', 'Rename'],
  ['delete', 'Delete'],
  ['read', 'Read'],
];
/** Who writes or reads the table at the cursor (F-NAV-11). Typing `temporary`, `insert` or a name narrows the list. */
async function recordCalls() {
  const editor = vscode.window.activeTextEditor;
  if (editor?.document.languageId !== 'cal') {
    void vscode.window.showInformationMessage('Open a C/AL file and put the cursor on a record or a table.');
    return;
  }
  const { line, character } = editor.selection.active;
  const answer = await client?.sendRequest<{ table: string; calls: RecordCall[] } | null>('cal/recordCalls', {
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
  const pick = vscode.window.createQuickPick<vscode.QuickPickItem & { place?: Place }>();
  pick.title = `Who writes or reads ${answer.table}`;
  pick.placeholder = 'Narrow by object, function, or: insert, modify, delete, read, temporary, database';
  pick.matchOnDescription = pick.matchOnDetail = true;
  pick.items = DOES.flatMap(([does, title]) => {
    const some = answer.calls.filter((c) => c.does === does);
    return some.length
      ? [
          { label: `${title} (${some.length})`, kind: vscode.QuickPickItemKind.Separator },
          ...some.map((c) => ({
            label: c.object || vscode.workspace.asRelativePath(vscode.Uri.parse(c.place.uri)),
            description: `${c.function ? `${c.function}, ` : ''}line ${c.place.range.start.line + 1} · ${c.temporary ? 'temporary' : 'database'} ${does}`,
            detail: c.row,
            place: c.place,
          })),
        ]
      : [];
  });
  pick.onDidAccept(async () => {
    const place = pick.selectedItems[0]?.place;
    if (!place) {
      return;
    }
    pick.hide();
    const at = (p: { line: number; character: number }) => new vscode.Position(p.line, p.character);
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(vscode.Uri.parse(place.uri)), {
      selection: new vscode.Range(at(place.range.start), at(place.range.end)),
    });
  });
  pick.onDidHide(() => pick.dispose());
  pick.show();
}
interface Target {
  title: string;
  location: { uri: string; range: { start: { line: number; character: number } } };
}
/** `t18`, `cod80`, `sales-post`: the server decides what fits, as it does for the symbol search (F-WSP-6). A key binding may bring the text along. */
function goToObject(query?: string) {
  const pick = vscode.window.createQuickPick<vscode.QuickPickItem & { target: Target }>();
  pick.placeholder = 'Number or name: t18, cod80, page customer, sales-post';
  let last = 0;
  const show = async (query: string) => {
    const mine = ++last;
    pick.busy = true;
    const answer = await client
      ?.sendRequest<{ complete: boolean; objects: Target[] }>('cal/objects', { query })
      .catch(() => undefined);
    if (mine !== last) {
      return;
    }
    pick.busy = false;
    pick.title =
      answer && !answer.complete ? 'Go to Object: the workspace has not been read completely' : 'Go to Object';
    pick.items = (answer?.objects ?? []).map((target) => ({
      label: target.title,
      description: vscode.workspace.asRelativePath(vscode.Uri.parse(target.location.uri)),
      alwaysShow: true,
      target,
    }));
  };
  pick.onDidChangeValue(show);
  pick.onDidAccept(async () => {
    const [chosen] = pick.selectedItems;
    if (!chosen) {
      return; // the answer is still on its way
    }
    pick.hide();
    const {
      uri,
      range: { start },
    } = chosen.target.location;
    const at = new vscode.Position(start.line, start.character);
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(vscode.Uri.parse(uri)), {
      selection: new vscode.Range(at, at),
    });
  });
  pick.onDidHide(() => {
    last++;
    pick.dispose();
  });
  pick.show();
  if (typeof query === 'string') {
    pick.value = query;
  }
  void show(pick.value);
}

/** `.txt` and `.nav` belong to others too: such a file is ours only when its first line says so (F-WSP-3). */
async function opened(document: vscode.TextDocument, log: vscode.LogOutputChannel) {
  try {
    if (
      document.languageId === 'plaintext' &&
      /\.(?:txt|nav)$/i.test(document.uri.path) &&
      looksLikeCal(document.getText(new vscode.Range(0, 0, 20, 0)))
    ) {
      await vscode.languages.setTextDocumentLanguage(document, 'cal'); // opens it again, as C/AL
      return;
    }
    if (document.languageId === 'cal') {
      await checkEncoding(document, false);
    }
  } catch (e) {
    log.warn(`${document.uri.path.split('/').pop()}: ${e}`);
  }
}

/** A wrong encoding garbles captions, and saving makes that permanent (F-WSP-2). Says so before anybody edits; never converts. */
async function checkEncoding(document: vscode.TextDocument, always: boolean) {
  const key = document.uri.toString();
  if (document.uri.scheme === 'untitled' || document.uri.scheme === 'git' || asked.has(key)) {
    return;
  }
  const configured = vscode.workspace.getConfiguration('cal', document).get<string>('encoding');
  const chosen = configured && configured !== 'auto' ? configured : undefined;
  const found = detectEncoding(await vscode.workspace.fs.readFile(document.uri), chosen);
  if (found.ascii || found.encoding === document.encoding) {
    if (always) {
      void vscode.window.showInformationMessage(
        `This file is read as ${document.encoding}${found.ascii ? '. It contains only characters that are the same in every encoding.' : ', which fits its contents.'}`,
      );
    }
    return;
  }
  if (chosen === found.encoding && !document.isDirty) {
    // the user has said how to read these files
    await vscode.workspace.openTextDocument(document.uri, { encoding: found.encoding });
    return;
  }
  // Both code pages give possible letters: silent, unless the letters are certainly broken because this is no UTF-8.
  if (!found.certain && !always && !document.encoding.startsWith('utf')) {
    return;
  }
  asked.add(key);
  const reopen = `Reopen as ${found.encoding}`;
  const remember = 'Always in This Workspace';
  const choices = vscode.workspace.workspaceFolders ? [reopen, remember] : [reopen];
  const answer = await vscode.window.showWarningMessage(
    found.certain
      ? `This C/AL file looks like ${found.encoding}, but was opened as ${document.encoding}. Accented letters are shown wrong, and saving would damage them.`
      : `This C/AL file was opened as ${document.encoding}. It may be ${found.encoding}, but its letters do not prove it. Do the accented letters look right?`,
    ...choices,
  );
  if (!answer) {
    return;
  }
  if (document.isDirty) {
    void vscode.window.showWarningMessage(
      'Undo or save your changes first: the file can only be read again without unsaved changes.',
    );
    asked.delete(key);
    return;
  }
  if (answer === remember) {
    // `.txt` and `.nav` files are plain text until their first line was read, so VS Code's own setting for C/AL comes too late for them.
    if (!found.encoding.startsWith('utf')) {
      await vscode.workspace
        .getConfiguration('cal')
        .update('encoding', found.encoding, vscode.ConfigurationTarget.Workspace);
    }
    await vscode.workspace
      .getConfiguration('files', { languageId: 'cal' })
      .update('encoding', found.encoding, vscode.ConfigurationTarget.Workspace, true);
  }
  await vscode.workspace.openTextDocument(document.uri, { encoding: found.encoding });
}

interface Languages {
  languages?: { id: string; extensions?: string[] }[];
}
const otherOwners = (context: vscode.ExtensionContext) =>
  vscode.extensions.all.filter(
    (e) =>
      e.id !== context.extension.id &&
      (e.packageJSON?.contributes as Languages | undefined)?.languages?.some((l) =>
        l.extensions?.some((x) => x.toLowerCase() === '.cal'),
      ),
  );

async function warnAboutOtherOwner(context: vscode.ExtensionContext) {
  const others = otherOwners(context)
    .map((e) => e.packageJSON.displayName ?? e.id)
    .join(', ');
  if (!others || context.globalState.get('otherOwner') === others) {
    return;
  }
  await context.globalState.update('otherOwner', others);
  void vscode.window.showWarningMessage(
    `${others} also claims .cal files. If C/AL features are missing, disable one of the two extensions.`,
  );
}

/** Everything needed to help somebody, without source code, names or paths (F-WSP-13). */
async function reportProblem(context: vscode.ExtensionContext) {
  const d = vscode.window.activeTextEditor?.document;
  const editor = vscode.workspace.getConfiguration('editor', d);
  const report = {
    extension: context.extension.packageJSON.version,
    vscode: vscode.version,
    platform: `${process.platform} ${process.arch}`,
    server: client?.isRunning() ? 'running' : 'not running',
    file: d && {
      language: d.languageId,
      extension: /\.[^./\\]*$/.exec(d.uri.path)?.[0],
      scheme: d.uri.scheme,
      encoding: d.encoding,
      lineEnding: d.eol === vscode.EndOfLine.LF ? 'LF' : 'CRLF',
      lines: d.lineCount,
    },
    otherExtensionsForCal: otherOwners(context).map((e) => e.id),
    settings: {
      theme: vscode.workspace.getConfiguration('workbench').get('colorTheme'),
      folding: editor.get('folding'),
      foldingStrategy: editor.get('foldingStrategy'),
      cal: vscode.workspace.getConfiguration('cal'),
    },
    state: client?.isRunning() ? await client.sendRequest('cal/state') : undefined,
  };
  const text = JSON.stringify(report, null, 2);
  await vscode.env.clipboard.writeText(text);
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ language: 'json', content: text }));
  void vscode.window.showInformationMessage(
    'Copied. It contains no source code: please read it, then paste it into your report.',
  );
}
