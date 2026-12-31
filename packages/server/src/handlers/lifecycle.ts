import { BASELINE_FILE, COLOURS, RULE_FILE, SHADES } from '@cal/core';
import {
  CodeActionKind,
  DidChangeWatchedFilesNotification,
  FileChangeType,
  type InitializeParams,
  type ServerCapabilities,
  TextDocumentSyncKind,
  WatchKind,
} from 'vscode-languageserver/node';
import type { Session } from '../session/session.ts';
import type { InitializationOptions } from '../protocol.ts';
import { readClientSupport, readSettings } from '../session/settings.ts';
import { answerExtension } from '../messages.ts';

const ALL_FILES = { filters: [{ scheme: 'file', pattern: { glob: '**/*' } }] };
const CAPABILITIES: ServerCapabilities = {
  textDocumentSync: { openClose: true, change: TextDocumentSyncKind.Incremental, save: true },
  documentSymbolProvider: true,
  foldingRangeProvider: true,
  selectionRangeProvider: true,
  hoverProvider: true,
  completionProvider: { triggerCharacters: ['.', ':', '"', '(', ',', '='], resolveProvider: true },
  signatureHelpProvider: { triggerCharacters: ['(', ','], retriggerCharacters: [')'] },
  definitionProvider: true,
  typeDefinitionProvider: true,
  referencesProvider: true,
  renameProvider: { prepareProvider: true },
  implementationProvider: true,
  callHierarchyProvider: true,
  codeActionProvider: { codeActionKinds: [CodeActionKind.QuickFix] },
  codeLensProvider: { resolveProvider: true },
  workspaceSymbolProvider: true,
  documentHighlightProvider: true,
  inlayHintProvider: true,
  // Only what is on the screen: colouring 3.5 MB after every key would delay everything else.
  semanticTokensProvider: {
    legend: { tokenTypes: [...COLOURS], tokenModifiers: [...SHADES] },
    range: true,
    full: false,
  },
  workspace: {
    workspaceFolders: { supported: true, changeNotifications: true },
    fileOperations: { willDelete: ALL_FILES, didDelete: ALL_FILES },
  },
};

/** Start, folders and files of the workspace, and the end. */
export function registerLifecycle(session: Session) {
  const { connection } = session;
  connection.onInitialize((params) => {
    initialize(session, params);
    return { capabilities: CAPABILITIES, serverInfo: { name: 'cal-language-server' } };
  });
  connection.onInitialized(() => {
    if (session.support.watchedFiles) {
      watchFiles(session);
    }
    if (session.support.workspaceFolders) {
      followFolders(session);
    }
    session.readFirstSettings();
    session.readWorkspace();
  });
  connection.onDidChangeWatchedFiles(({ changes }) => {
    if (changes.some(({ uri }) => session.ruleFiles.mayConcern(uri) || session.baselineFile.mayConcern(uri))) {
      session.projectFilesChanged();
    }
    session.projectCheck.filesChanged(changes.map(({ uri }) => uri));
    void session.index.filesChanged(
      changes.map(({ uri, type }) => ({ uri, deleted: type === FileChangeType.Deleted })),
    );
  });
  // Also after the user stopped the reading.
  answerExtension(connection, 'cal/index/start', () => session.readWorkspace({ again: true }));
  connection.onShutdown(() => session.stop());
}

function initialize(session: Session, { initializationOptions, workspaceFolders, capabilities }: InitializeParams) {
  const { cache, settings }: InitializationOptions = initializationOptions ?? {};
  session.written = settings ?? {};
  session.settings = readSettings(session.written);
  session.support = readClientSupport(capabilities);
  session.folders = (workspaceFolders ?? []).map((folder) => folder.uri);
  session.useCache(typeof cache === 'string' ? cache : undefined);
}

function watchFiles({ connection }: Session) {
  // Deleting or moving a folder is one event, with the name of the folder: so everything that comes and goes is watched.
  const watchers = [
    { globPattern: '**/*', kind: WatchKind.Create | WatchKind.Delete },
    { globPattern: '**/*.{[tT][xX][tT],[cC][aA][lL],[nN][aA][vV]}', kind: WatchKind.Change },
    { globPattern: `**/{${RULE_FILE},${BASELINE_FILE}}`, kind: WatchKind.Change },
  ];
  connection.client
    .register(DidChangeWatchedFilesNotification.type, { watchers })
    .catch((error) => connection.console.warn(`Changes of files are not followed: ${error}`));
}

function followFolders(session: Session) {
  const { workspace, console } = session.connection;
  workspace.onDidChangeWorkspaceFolders(async ({ added, removed }) => {
    const gone = new Set(removed.map((folder) => folder.uri));
    session.folders = [...session.folders.filter((uri) => !gone.has(uri)), ...added.map((folder) => folder.uri)];
    try {
      // The event does not say in which order they stand, and the first rule file counts.
      const folders = await workspace.getWorkspaceFolders();
      session.folders = folders?.map((folder) => folder.uri) ?? session.folders;
    } catch (error) {
      console.warn(`The order of the folders is not known: ${error}`);
    }
    session.projectFilesChanged();
    session.projectCheck.forget();
    session.readWorkspace();
  });
}
