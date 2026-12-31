import * as vscode from 'vscode';
import type { InitializationOptions } from '@cal/server/protocol';
import { LanguageClient, type Position, TransportKind } from 'vscode-languageclient/node';
import { checkAgain, documentOpened, useProjectEncoding } from './encoding.ts';
import { goToObject } from './go-to-object.ts';
import { warnAboutOtherOwner } from './other-owners.ts';
import { showPlaces, showUses } from './places.ts';
import { checkProject, tellAboutUnused } from './check-project.ts';
import { FilesToRename } from './files-to-rename.ts';
import { recordCalls } from './record-calls.ts';
import { reportProblem } from './report.ts';
import { copyToRuleFile, projectSettings, writeSettings } from './project-settings.ts';
import { ask, onNews } from './server.ts';
import { UnusedView } from './unused-view.ts';

let client: LanguageClient | undefined;

export async function activate(context: vscode.ExtensionContext) {
  const log = vscode.window.createOutputChannel('C/AL', { log: true });
  const filesToRename = new FilesToRename(log);
  const started = createClient(context, log, filesToRename);
  client = started;
  context.subscriptions.push(
    log,
    filesToRename,
    started,
    new UnusedView(started),
    vscode.workspace.onDidOpenTextDocument((document) => void documentOpened(document, log)),
    vscode.commands.registerCommand('cal.readWorkspace', () => ask(started, 'cal/index/start')),
    vscode.commands.registerCommand('cal.goToObject', (query?: unknown) => goToObject(started, query)),
    vscode.commands.registerCommand('cal.showPlaces', showPlaces),
    vscode.commands.registerCommand('cal.showUses', (uri: string, at: Position, whenNone?: string) =>
      showUses(started, uri, at, whenNone),
    ),
    vscode.commands.registerCommand('cal.recordCalls', () => recordCalls(started)),
    onNews(started, 'cal/encoding', ({ encoding }) => useProjectEncoding(encoding ?? undefined, log)),
    onNews(started, 'cal/project/unusedSearched', (news) => tellAboutUnused(started, news)),
    vscode.commands.registerCommand('cal.projectSettings', (rule?: unknown) => projectSettings(started, rule)),
    vscode.commands.registerCommand('cal.writeSettings', () => writeSettings(started)),
    vscode.workspace.onDidChangeConfiguration((change) => copyToRuleFile(started, change)),
    vscode.commands.registerCommand('cal.checkProject', () => checkProject(started)),
    vscode.commands.registerCommand('cal.reportProblem', () => reportProblem(context, started)),
    vscode.commands.registerCommand('cal.checkEncoding', async () => {
      const document = vscode.window.activeTextEditor?.document;
      if (document) {
        await checkAgain(document);
      }
    }),
  );
  await started.start();
  await Promise.all(vscode.workspace.textDocuments.map((document) => documentOpened(document, log)));
  void warnAboutOtherOwner(context);
}

export const deactivate = () => client?.stop();

function createClient(
  context: vscode.ExtensionContext,
  log: vscode.LogOutputChannel,
  filesToRename: FilesToRename,
): LanguageClient {
  const module = context.asAbsolutePath('dist/server.js');
  return new LanguageClient(
    'cal',
    'C/AL',
    { run: { module, transport: TransportKind.ipc }, debug: { module, transport: TransportKind.ipc } },
    {
      documentSelector: [{ language: 'cal' }],
      outputChannel: log,
      initializationOptions: {
        cache: cachePath(context),
        settings: vscode.workspace.getConfiguration().get('cal'),
      } satisfies InitializationOptions,
      synchronize: { configurationSection: 'cal' },
      middleware: {
        // biome-ignore lint/complexity/useMaxParams: the library decides which there are
        async provideRenameEdits(document, position, newName, token, next) {
          const edit = await next(document, position, newName, token);
          if (edit) {
            await filesToRename.open(edit);
          }
          return edit;
        },
      },
    },
  );
}

/** The server writes its cache itself, so it needs a folder on this computer. */
const cachePath = ({ storageUri }: vscode.ExtensionContext) =>
  storageUri?.scheme === 'file' ? vscode.Uri.joinPath(storageUri, 'declarations.bin').fsPath : undefined;
