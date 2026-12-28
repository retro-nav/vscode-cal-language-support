import { dirname, join } from 'node:path';
import {
  type Connection, type Diagnostic, DiagnosticSeverity, type DocumentSymbol, FoldingRangeKind, ProposedFeatures, SymbolKind, DidChangeWatchedFilesNotification, FileChangeType, TextDocumentSyncKind, WatchKind, createConnection,
} from 'vscode-languageserver/node';
import { CalDocument, type Edit, declarations, Lines, applyEdits, type OutlineItem, type OutlineKind, folds, outline, problems, selections } from '@cal/core';
import { Index, fileOf } from './index.ts';
import { showProgress } from './progress.ts';

/** A document as the editor shows it: unsaved text counts, never the file. */
class Open {
  version: number;
  doc: CalDocument;
  lines: Lines;
  /** The text that `lines` belongs to. Ahead of `doc` only while changes come in. */
  text: string;
  constructor(text: string, version: number) { this.version = version; this.text = text; this.doc = new CalDocument(text); this.lines = new Lines(text); }
  show(text: string) { this.text = text; this.lines = new Lines(text); }
  offset(p: { line: number; character: number }) {
    const start = this.lines.start(p.line);
    let end = p.line + 1 < this.lines.count ? this.lines.start(p.line + 1) : this.text.length;
    while (end > start && /[\r\n]/.test(this.text[end - 1])) end--;
    return Math.min(start + p.character, end); // a column behind the end of a line means its end
  }
  range(start: number, end: number) { return { start: this.lines.position(start), end: this.lines.position(end) }; }
}

const RULES = 'https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/language/';
const CHAPTERS: Record<string, string> = { FMT: '01-source-format', LEX: '02-lexical', TYP: '03-types', EXP: '04-expressions', STM: '05-statements', DCL: '06-declarations', SEM: '10-compile-time-rules' };

const symbolKinds: Record<OutlineKind, SymbolKind> = {
  object: SymbolKind.Class, section: SymbolKind.Namespace, field: SymbolKind.Field, key: SymbolKind.Key, group: SymbolKind.Array, control: SymbolKind.Property,
  action: SymbolKind.Event, dataItem: SymbolKind.Struct, column: SymbolKind.Field, element: SymbolKind.Object, label: SymbolKind.String, menu: SymbolKind.Object,
  function: SymbolKind.Function, event: SymbolKind.Event, trigger: SymbolKind.Method,
};

/** `worker` is the program of the threads that read the workspace. */
export function serve(connection: Connection, worker: string) {
  const open = new Map<string, Open>();
  let off = new Set<string>(), folders: string[] = [], encoding: string | undefined, canProgress = false, canWatch = false, canFolders = false;
  const index = new Index(worker, () => progress()), progress = showProgress(connection, index, () => canProgress);
  const chosen = (setting: unknown) => (typeof setting === 'string' && setting !== 'auto' ? setting : undefined);
  /** Folders that are not on this computer cannot be read from here; what is open in them is known all the same. */
  const local = () => [...new Set(folders.filter(f => fileOf(f) !== f).map(fileOf))];

  connection.onInitialize(({ initializationOptions, workspaceFolders, capabilities: { window, workspace } }) => {
    off = new Set(initializationOptions?.problemsOff ?? []);
    encoding = chosen(initializationOptions?.encoding);
    folders = (workspaceFolders ?? []).map(f => f.uri);
    canProgress = window?.workDoneProgress === true;
    canWatch = workspace?.didChangeWatchedFiles?.dynamicRegistration === true;
    canFolders = workspace?.workspaceFolders === true;
    return {
      capabilities: {
        textDocumentSync: { openClose: true, change: TextDocumentSyncKind.Incremental },
        documentSymbolProvider: true, foldingRangeProvider: true, selectionRangeProvider: true,
        workspace: { workspaceFolders: { supported: true, changeNotifications: true } },
      },
      serverInfo: { name: 'cal-language-server' },
    };
  });

  /** The old side of a comparison is a document too, but nothing of it is true now. */
  const counts = (uri: string) => { const scheme = uri.slice(0, uri.indexOf(':') + 1); return scheme === 'file:' || scheme === 'untitled:' || folders.some(f => f.startsWith(scheme)); };
  connection.onInitialized(() => {
    // Deleting or moving a folder is one event, with the name of the folder: so everything that comes and goes is watched.
    if (canWatch) void connection.client.register(DidChangeWatchedFilesNotification.type, { watchers: [
      { globPattern: '**/*', kind: WatchKind.Create | WatchKind.Delete }, { globPattern: '**/*.{[tT][xX][tT],[cC][aA][lL],[nN][aA][vV]}', kind: WatchKind.Change }] })
      .catch(e => connection.console.warn(`Changes of files are not followed: ${e}`));
    if (canFolders) connection.workspace.onDidChangeWorkspaceFolders(({ added, removed }) => {
      const gone = new Set(removed.map(f => f.uri));
      folders = [...folders.filter(f => !gone.has(f)), ...added.map(f => f.uri)];
      void index.start(local());
    });
    void index.start(local(), encoding);
  });
  connection.onDidChangeWatchedFiles(({ changes }) => { void index.filesChanged(changes.map(c => ({ uri: c.uri, deleted: c.type === FileChangeType.Deleted }))); });
  /** Reads the workspace again, also after the user stopped it. */
  connection.onRequest('cal/index/start', () => { void index.start(local(), encoding); });

  const publish = (uri: string) => {
    const o = open.get(uri);
    if (!o) return;
    const diagnostics: Diagnostic[] = [];
    for (const p of o.doc.problems()) {
      if (off.has(p.code)) continue;
      const { rule, message } = problems[p.code];
      let { start } = p, end = start + p.width;
      if (end === start) { // something is missing: mark the character before it, so that there is something to see
        if (start > 0 && !/\s/.test(o.doc.text[start - 1])) start--; else end++;
      }
      diagnostics.push({
        range: o.range(start, Math.min(end, o.doc.text.length)), severity: DiagnosticSeverity.Error, source: 'C/AL', code: p.code,
        codeDescription: { href: `${RULES}${CHAPTERS[rule.slice(0, 3)]}.md` }, message: message.replace('{0}', p.detail ?? ''),
      });
    }
    void connection.sendDiagnostics({ uri, version: o.version, diagnostics });
  };

  connection.onDidOpenTextDocument(({ textDocument: d }) => { const o = new Open(d.text, d.version); open.set(d.uri, o); if (counts(d.uri)) index.opened(d.uri, () => declarations(o.doc)); publish(d.uri); });
  connection.onDidChangeTextDocument(({ textDocument: d, contentChanges }) => {
    const o = open.get(d.uri);
    if (!o) return;
    // Replace All and several cursors send many changes, from the last in the text to the first. Those are read together.
    let text = o.doc.text, batch: Edit[] = [], stale = false;
    const flush = () => { if (batch.length) { text = applyEdits(text, batch); o.show(text); batch = []; stale = true; } };
    for (const c of contentChanges) {
      if (!('range' in c)) { batch = []; text = c.text; o.show(text); stale = true; continue; }
      let start = o.offset(c.range.start), end = Math.max(start, o.offset(c.range.end));
      if (batch.length && end > batch[batch.length - 1].start) { flush(); start = o.offset(c.range.start); end = Math.max(start, o.offset(c.range.end)); }
      batch.push({ start, end, text: c.text });
    }
    if (stale) { flush(); o.doc = new CalDocument(text); }
    else {
      o.doc.editAll(batch);
      const [{ start, end, text: typed }] = batch.length ? batch : [{ start: 0, end: 0, text: '' }];
      if (batch.length === 1 && typed.length < 10000) o.lines.edit(start, end, typed.length, o.doc.text);
      else if (batch.length) o.lines = new Lines(o.doc.text);
    }
    o.text = o.doc.text;
    o.version = d.version;
    index.edited(d.uri);
    publish(d.uri); // at once: outline and folding of a large object, which the editor asks for next, would delay it
  });
  connection.onDidCloseTextDocument(({ textDocument: { uri } }) => {
    open.delete(uri);
    index.closed(uri);
    void connection.sendDiagnostics({ uri, diagnostics: [] });
  });
  connection.onDidChangeConfiguration(({ settings }) => {
    off = new Set(settings?.cal?.problems?.off ?? []);
    for (const uri of open.keys()) publish(uri);
    const now = chosen(settings?.cal?.encoding);
    if (now !== encoding) { encoding = now; void index.start(local(), encoding); }
  });

  connection.onDocumentSymbol(({ textDocument: { uri } }) => {
    const o = open.get(uri);
    if (!o) return [];
    const convert = (i: OutlineItem): DocumentSymbol => ({
      name: i.name, detail: i.detail, kind: symbolKinds[i.kind], range: o.range(i.start, i.end), selectionRange: o.range(i.nameStart, i.nameEnd), children: i.children.map(convert),
    });
    return outline(o.doc).map(convert);
  });
  connection.onFoldingRanges(({ textDocument: { uri } }) => {
    const o = open.get(uri);
    return o ? folds(o.doc, o.lines).map(f => ({ startLine: f.start, endLine: f.end, kind: f.kind === 'comment' ? FoldingRangeKind.Comment : f.kind === 'region' ? FoldingRangeKind.Region : undefined })) : [];
  });
  connection.onSelectionRanges(({ textDocument: { uri }, positions }) => {
    const o = open.get(uri);
    if (!o) return [];
    return positions.map(p => {
      type Range = { range: ReturnType<Open['range']>; parent?: Range };
      let outer: Range | undefined;
      for (const s of selections(o.doc, o.offset(p)).reverse()) outer = { range: o.range(s.start, s.end), parent: outer };
      return outer ?? { range: { start: p, end: p } };
    });
  });

  /** For the problem report (F-WSP-13): numbers only, no names and no source text. */
  connection.onRequest('cal/state', () => ({ index: index.status, open: [...open.values()].map(o => ({
    characters: o.doc.text.length, lines: o.lines.count, problems: o.doc.problems().length, notUnderstood: o.doc.gaps(), lastRead: o.doc.lastParse,
  })) }));
  connection.onShutdown(() => index.stop());
  connection.listen();
}

if (process.env.VITEST === undefined) serve(createConnection(ProposedFeatures.all), join(dirname(process.argv[1]), 'worker.js'));
