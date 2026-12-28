import { dirname, join } from 'node:path';
import {
  type CodeLens,
  type CompletionList,
  type Connection,
  type Diagnostic,
  DiagnosticSeverity,
  type DocumentHighlight,
  DocumentHighlightKind,
  type DocumentSymbol,
  type InlayHint,
  type Location,
  SemanticTokensBuilder,
  type SignatureHelp,
  FoldingRangeKind,
  MarkupKind,
  ProposedFeatures,
  SymbolKind,
  DidChangeWatchedFilesNotification,
  FileChangeType,
  TextDocumentSyncKind,
  WatchKind,
  createConnection,
} from 'vscode-languageserver/node';
import {
  numberRanges,
  valueKind,
  labelAt,
  propertyAt,
  valueOffer,
  valuesOf,
  type Binding,
  COLOURS,
  CalDocument,
  type Edit,
  type HintKinds,
  Meanings,
  type ObjectDeclaration,
  RECORD_CALLS,
  SHADES,
  fold,
  objectWord,
  colour,
  callsOn,
  completion,
  functionAt,
  signature,
  typeAt,
  hints,
  identity,
  isShared,
  pairs,
  spellings,
  declarations,
  Lines,
  findObject,
  pack,
  applyEdits,
  type OutlineItem,
  type OutlineKind,
  folds,
  outline,
  problems,
  selections,
} from '@cal/core';
import {
  type Entry,
  asBinding,
  entries,
  functions,
  item,
  propertyEntries,
  statements,
  types,
  undeclared,
  valueEntries,
} from './complete.ts';
import {
  SLICE,
  functionAt as whereIs,
  places,
  search,
  subscribers,
  symbol,
  tableAt,
  titleOf,
  typePlaces,
  uriOf,
} from './find.ts';
import { hover, labelHover, propertyText } from './hover.ts';
import { Index, fileOf } from './index.ts';
import { PATIENCE, longWork, showProgress } from './progress.ts';
import { type Search, usesInFiles } from './uses.ts';

/** A document as the editor shows it: unsaved text counts, never the file. */
class Open {
  version: number;
  doc: CalDocument;
  lines: Lines;
  /** The text that `lines` belongs to. Ahead of `doc` only while changes come in. */
  text: string;
  /** What the names mean, for this text and what the index knew then. */
  private known?: { meanings: Meanings; doc: CalDocument; edits: number; generation: number };
  /** Grows with every change of the text. */
  edits = 0;
  constructor(text: string, version: number) {
    this.version = version;
    this.text = text;
    this.doc = new CalDocument(text);
    this.lines = new Lines(text);
  }
  show(text: string) {
    this.text = text;
    this.lines = new Lines(text);
  }
  offset(p: { line: number; character: number }) {
    const start = this.lines.start(p.line);
    let end = p.line + 1 < this.lines.count ? this.lines.start(p.line + 1) : this.text.length;
    while (end > start && /[\r\n]/.test(this.text[end - 1])) {
      end--;
    }
    return Math.min(start + p.character, end); // a column behind the end of a line means its end
  }
  private mine?: { objects: ObjectDeclaration[]; doc: CalDocument; edits: number };
  /** Its objects, with places in this text. */
  declared(): ObjectDeclaration[] {
    if (this.mine?.doc !== this.doc || this.mine.edits !== this.edits) {
      this.mine = { objects: declarations(this.doc), doc: this.doc, edits: this.edits };
    }
    return this.mine.objects;
  }
  meanings(index: Index): Meanings {
    const generation = index.now();
    if (this.known?.doc !== this.doc || this.known.edits !== this.edits || this.known.generation !== generation) {
      this.known = { meanings: new Meanings(this.doc, index), doc: this.doc, edits: this.edits, generation };
    }
    return this.known.meanings;
  }
  range(start: number, end: number) {
    return { start: this.lines.position(start), end: this.lines.position(end) };
  }
}

/** Navigation waits this long for the index at most (Q-PER-5). */
const WAIT = 1500;
/** Colours and hints are asked for again this long after something else changed. */
const SETTLE = 300;
const RULES = 'https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/language/';
const CHAPTERS: Record<string, string> = {
  FMT: '01-source-format',
  LEX: '02-lexical',
  TYP: '03-types',
  EXP: '04-expressions',
  STM: '05-statements',
  DCL: '06-declarations',
  SEM: '10-compile-time-rules',
};

const symbolKinds: Record<OutlineKind, SymbolKind> = {
  object: SymbolKind.Class,
  section: SymbolKind.Namespace,
  field: SymbolKind.Field,
  key: SymbolKind.Key,
  group: SymbolKind.Array,
  control: SymbolKind.Property,
  action: SymbolKind.Event,
  dataItem: SymbolKind.Struct,
  column: SymbolKind.Field,
  element: SymbolKind.Object,
  label: SymbolKind.String,
  menu: SymbolKind.Object,
  function: SymbolKind.Function,
  event: SymbolKind.Event,
  trigger: SymbolKind.Method,
};

/** `worker` is the program of the threads that read the workspace. */
export function serve(
  connection: Connection,
  worker: string,
  seeker: string,
  /** Work that is over sooner shows no progress. */ patience = PATIENCE,
) {
  const open = new Map<string, Open>();
  let off = new Set<string>();
  let folders: string[] = [];
  let encoding: string | undefined;
  let canProgress = false;
  let canWatch = false;
  let canFolders = false;
  let whole = false;
  let canRecolour = false;
  let canHintAgain = false;
  let canCountAgain = false;
  let canFill = false;
  let lenses = { events: true };
  const lensesFrom = (s?: { events?: boolean }) => ({ events: s?.events !== false });
  const hintsFrom = (s?: Partial<HintKinds>): HintKinds => ({
    objectNames: s?.objectNames !== false,
    textConstants: s?.textConstants !== false,
    parameterNames: s?.parameterNames === 'literals' || s?.parameterNames === 'all' ? s.parameterNames : 'off',
    optionNumbers: s?.optionNumbers === true,
    withRecords: s?.withRecords === true,
    temporaryRecords: s?.temporaryRecords === true,
  });
  let wanted = hintsFrom();
  let ranges = numberRanges(undefined);
  let index = new Index(worker);
  let progress = () => {};
  /** The place of the cache comes with the first message. */
  const begin = (cache?: string) => {
    index = new Index(
      worker,
      () => {
        progress();
        if (!index.busy) {
          again();
        }
      },
      cache,
    );
    progress = showProgress(connection, index, () => canProgress);
  };
  const chosen = (setting: unknown) => (typeof setting === 'string' && setting !== 'auto' ? setting : undefined);
  /** Folders that are not on this computer cannot be read from here; what is open in them is known all the same. */
  const local = () => [...new Set(folders.filter((f) => fileOf(f) !== f).map(fileOf))];

  connection.onInitialize(
    ({ initializationOptions, workspaceFolders, capabilities: { window, workspace, textDocument } }) => {
      off = new Set(initializationOptions?.problemsOff ?? []);
      begin(typeof initializationOptions?.cache === 'string' ? initializationOptions.cache : undefined);
      encoding = chosen(initializationOptions?.encoding);
      whole = initializationOptions?.completeWorkspace === true;
      wanted = hintsFrom(initializationOptions?.hints);
      lenses = lensesFrom(initializationOptions?.lenses);
      ranges = numberRanges(initializationOptions?.numberRanges);
      canFill = textDocument?.completion?.completionItem?.snippetSupport === true;
      canCountAgain = workspace?.codeLens?.refreshSupport === true;
      canRecolour = workspace?.semanticTokens?.refreshSupport === true;
      canHintAgain = workspace?.inlayHint?.refreshSupport === true;
      folders = (workspaceFolders ?? []).map((f) => f.uri);
      canProgress = window?.workDoneProgress === true;
      canWatch = workspace?.didChangeWatchedFiles?.dynamicRegistration === true;
      canFolders = workspace?.workspaceFolders === true;
      return {
        capabilities: {
          textDocumentSync: { openClose: true, change: TextDocumentSyncKind.Incremental },
          documentSymbolProvider: true,
          foldingRangeProvider: true,
          selectionRangeProvider: true,
          hoverProvider: true,
          completionProvider: { triggerCharacters: ['.', ':', '"', '(', ',', '='], resolveProvider: true },
          signatureHelpProvider: { triggerCharacters: ['(', ','], retriggerCharacters: [')'] },
          definitionProvider: true,
          typeDefinitionProvider: true,
          referencesProvider: true,
          implementationProvider: true,
          codeLensProvider: {},
          workspaceSymbolProvider: true,
          documentHighlightProvider: true,
          inlayHintProvider: true,
          // Only what is on the screen: colouring 3.5 MB after every key would delay everything else.
          semanticTokensProvider: {
            legend: { tokenTypes: [...COLOURS], tokenModifiers: [...SHADES] },
            range: true,
            full: false,
          },
          workspace: { workspaceFolders: { supported: true, changeNotifications: true } },
        },
        serverInfo: { name: 'cal-language-server' },
      };
    },
  );

  /** The old side of a comparison is a document too, but nothing of it is true now. */
  const counts = (uri: string) => {
    const scheme = uri.slice(0, uri.indexOf(':') + 1);
    return scheme === 'file:' || scheme === 'untitled:' || folders.some((f) => f.startsWith(scheme));
  };
  connection.onInitialized(() => {
    // Deleting or moving a folder is one event, with the name of the folder: so everything that comes and goes is watched.
    if (canWatch) {
      void connection.client
        .register(DidChangeWatchedFilesNotification.type, {
          watchers: [
            { globPattern: '**/*', kind: WatchKind.Create | WatchKind.Delete },
            { globPattern: '**/*.{[tT][xX][tT],[cC][aA][lL],[nN][aA][vV]}', kind: WatchKind.Change },
          ],
        })
        .catch((e) => connection.console.warn(`Changes of files are not followed: ${e}`));
    }
    if (canFolders) {
      connection.workspace.onDidChangeWorkspaceFolders(({ added, removed }) => {
        const gone = new Set(removed.map((f) => f.uri));
        folders = [...folders.filter((f) => !gone.has(f)), ...added.map((f) => f.uri)];
        void index.start(local());
      });
    }
    void index.start(local(), encoding);
  });
  connection.onDidChangeWatchedFiles(({ changes }) => {
    void index.filesChanged(changes.map((c) => ({ uri: c.uri, deleted: c.type === FileChangeType.Deleted })));
  });
  /** Reads the workspace again, also after the user stopped it. */
  connection.onRequest('cal/index/start', () => {
    void index.start(local(), encoding, true);
  });

  const publish = (uri: string) => {
    const o = open.get(uri);
    if (!o) {
      return;
    }
    const diagnostics: Diagnostic[] = [];
    for (const p of o.doc.problems()) {
      if (off.has(p.code)) {
        continue;
      }
      const { rule, message } = problems[p.code];
      let { start } = p;
      let end = start + p.width;
      if (end === start) {
        // something is missing: mark the character before it, so that there is something to see
        if (start > 0 && !/\s/.test(o.doc.text[start - 1])) {
          start--;
        } else {
          end++;
        }
      }
      diagnostics.push({
        range: o.range(start, Math.min(end, o.doc.text.length)),
        severity: DiagnosticSeverity.Error,
        source: 'C/AL',
        code: p.code,
        codeDescription: { href: `${RULES}${CHAPTERS[rule.slice(0, 3)]}.md` },
        message: message.replace('{0}', p.detail ?? ''),
      });
    }
    void connection.sendDiagnostics({ uri, version: o.version, diagnostics });
  };

  connection.onDidOpenTextDocument(({ textDocument: d }) => {
    const o = new Open(d.text, d.version);
    open.set(d.uri, o);
    if (counts(d.uri)) {
      index.opened(d.uri, () => pack(declarations(o.doc), o.lines));
    }
    publish(d.uri);
  });
  connection.onDidChangeTextDocument(({ textDocument: d, contentChanges }) => {
    const o = open.get(d.uri);
    if (!o) {
      return;
    }
    // Replace All and several cursors send many changes, from the last in the text to the first. Those are read together.
    let text = o.doc.text;
    let batch: Edit[] = [];
    let stale = false;
    const flush = () => {
      if (batch.length) {
        text = applyEdits(text, batch);
        o.show(text);
        batch = [];
        stale = true;
      }
    };
    for (const c of contentChanges) {
      if (!('range' in c)) {
        batch = [];
        text = c.text;
        o.show(text);
        stale = true;
        continue;
      }
      let start = o.offset(c.range.start);
      let end = Math.max(start, o.offset(c.range.end));
      if (batch.length && end > batch[batch.length - 1].start) {
        flush();
        start = o.offset(c.range.start);
        end = Math.max(start, o.offset(c.range.end));
      }
      batch.push({ start, end, text: c.text });
    }
    if (stale) {
      flush();
      o.doc = new CalDocument(text);
    } else {
      o.doc.editAll(batch);
      const [{ start, end, text: typed }] = batch.length ? batch : [{ start: 0, end: 0, text: '' }];
      if (batch.length === 1 && typed.length < 10000) {
        o.lines.edit(start, end, typed.length, o.doc.text);
      } else if (batch.length) {
        o.lines = new Lines(o.doc.text);
      }
    }
    o.text = o.doc.text;
    o.version = d.version;
    o.edits++;
    index.edited(d.uri);
    if (open.size > 1) {
      again();
    }
    publish(d.uri); // at once: outline and folding of a large object, which the editor asks for next, would delay it
  });
  connection.onDidCloseTextDocument(({ textDocument: { uri } }) => {
    open.delete(uri);
    index.closed(uri);
    void connection.sendDiagnostics({ uri, diagnostics: [] });
  });
  connection.onDidChangeConfiguration(({ settings }) => {
    off = new Set(settings?.cal?.problems?.off ?? []);
    for (const uri of open.keys()) {
      publish(uri);
    }
    whole = settings?.cal?.completeWorkspace === true;
    wanted = hintsFrom(settings?.cal?.hints);
    lenses = lensesFrom(settings?.cal?.lenses);
    ranges = numberRanges(settings?.cal?.numberRanges);
    if (canRecolour) {
      connection.languages.semanticTokens.refresh();
    }
    if (canCountAgain) {
      void connection.sendRequest('workspace/codeLens/refresh');
    }
    if (canHintAgain) {
      void connection.languages.inlayHint.refresh();
    }
    const now = chosen(settings?.cal?.encoding);
    if (now !== encoding) {
      encoding = now;
      void index.start(local(), encoding);
    }
  });

  connection.onDocumentSymbol(({ textDocument: { uri } }) => {
    const o = open.get(uri);
    if (!o) {
      return [];
    }
    const convert = (i: OutlineItem): DocumentSymbol => ({
      name: i.name,
      detail: i.detail,
      kind: symbolKinds[i.kind],
      range: o.range(i.start, i.end),
      selectionRange: o.range(i.nameStart, i.nameEnd),
      children: i.children.map(convert),
    });
    return outline(o.doc).map(convert);
  });
  connection.onFoldingRanges(({ textDocument: { uri } }) => {
    const o = open.get(uri);
    return o
      ? folds(o.doc, o.lines).map((f) => ({
          startLine: f.start,
          endLine: f.end,
          kind:
            f.kind === 'comment' ? FoldingRangeKind.Comment : f.kind === 'region' ? FoldingRangeKind.Region : undefined,
        }))
      : [];
  });
  connection.onSelectionRanges(({ textDocument: { uri }, positions }) => {
    const o = open.get(uri);
    if (!o) {
      return [];
    }
    return positions.map((p) => {
      type Range = { range: ReturnType<Open['range']>; parent?: Range };
      let outer: Range | undefined;
      for (const s of selections(o.doc, o.offset(p)).reverse()) {
        outer = { range: o.range(s.start, s.end), parent: outer };
      }
      return outer ?? { range: { start: p, end: p } };
    });
  });

  // ---- what names mean (F-HOV, F-NAV)

  /** The name at a place. Waits a moment for the index only when the answer depends on what is not known yet (Q-PER-5). */
  async function nameAt(
    uri: string,
    position: { line: number; character: number },
    stopped: () => boolean,
  ): Promise<{ o: Open; name: Binding; complete: boolean } | undefined> {
    const ask = () => {
      const o = open.get(uri);
      const name = o?.meanings(index).at(o.offset(position));
      return o && name && { o, name };
    };
    let found = ask();
    const open_ =
      found &&
      (found.name.unsure ||
        found.name.meaning.is === 'unknown' ||
        found.name.meaning.is === 'no member' ||
        (found.name.meaning.is === 'object' && !found.name.meaning.object));
    const complete = await index.ready(open_ ? WAIT : 0);
    if (stopped()) {
      return undefined;
    }
    if (open_) {
      found = ask();
    }
    return found && { ...found, complete };
  }
  connection.onHover(async ({ textDocument: { uri }, position }, token) => {
    const found = await nameAt(uri, position, () => token.isCancellationRequested);
    if (!found) {
      const o = open.get(uri);
      const label = o && labelAt(o.doc, o.offset(position));
      return label
        ? { contents: { kind: MarkupKind.Markdown, value: labelHover(label) }, range: o.range(label.start, label.end) }
        : null;
    }
    const { o, name, complete } = found;
    const [part] = o.meanings(index).parts(name.start, name.end);
    const value = hover(name, {
      doc: o.doc,
      complete: complete || !local().length,
      whole,
      find: (type) => findObject(index, part.declared, type),
    });
    return value ? { contents: { kind: MarkupKind.Markdown, value }, range: o.range(name.start, name.end) } : null;
  });
  /** The list shown last, for the text beside it. */
  let offered: { list: Entry[]; uri: string; at: number; id: number } = { list: [], uri: '', at: 0, id: 0 };
  connection.onCompletion(
    async ({ textDocument: { uri }, position, context }, token): Promise<CompletionList | null> => {
      const by = context?.triggerCharacter;
      const ask = () => {
        const o = open.get(uri);
        const at = o?.offset(position);
        const found = o && completion(o.doc, o.meanings(index), index, at!);
        return o && found && { o, at: at!, found };
      };
      const offers = (
        o: Open,
        at: number,
        list: Entry[],
        start: number,
        end: number,
        quoted: boolean,
        isIncomplete: boolean,
      ): CompletionList => {
        const id = offered.id + 1;
        const range = o.range(start, end);
        offered = { list, uri, at, id };
        return {
          isIncomplete,
          items: list.flatMap((e, n) => {
            if (e.snippet && !canFill) {
              return [];
            }
            const one = item(e, n, quoted, e.at ? o.range(e.at.start, e.at.end) : range, [id, n]);
            return e.also
              ? { ...one, additionalTextEdits: [{ range: o.range(e.also.start, e.also.end), newText: e.also.text }] }
              : one;
          }),
        };
      };
      let now = ask();
      if (!now) {
        // not in code: a declaration, or a new function
        const wants = (o: Open | undefined) => {
          const at = o?.offset(position) ?? 0;
          return o && { o, at, type: typeAt(o.doc, at), routine: by ? undefined : functionAt(o.doc, at) };
        };
        let place = wants(open.get(uri));
        if (place?.type || place?.routine) {
          const ready = await index.ready(WAIT);
          if (token.isCancellationRequested) {
            return null;
          }
          place = wants(open.get(uri));
          if (place?.type && by !== '(' && by !== ',') {
            const { list } = types(place.type, index);
            return offers(place.o, place.at, list, place.type.start, place.type.end, false, true);
          }
          if (place?.routine) {
            const { list, more } = functions(place.routine, index);
            return offers(place.o, place.at, list, place.routine.start, place.routine.end, false, more || !ready);
          }
          return null;
        }
        // Properties and their values (F-CMP-5).
        const here = (o: Open | undefined) => {
          const at = o?.offset(position) ?? 0;
          const property = o && propertyAt(o.doc, at);
          const [part] = o && property ? o.meanings(index).parts(at, at) : [];
          return (
            o &&
            property && {
              o,
              at,
              property,
              offer:
                property.is === 'value' && part ? valueOffer(o.doc, at, property, index, part.declared) : undefined,
            }
          );
        };
        let found = here(open.get(uri));
        if (found) {
          const open_ = found.offer?.objects || found.offer?.unseen;
          const ready = await index.ready(open_ ? WAIT : 0);
          if (token.isCancellationRequested) {
            return null;
          }
          if (open_) {
            found = here(open.get(uri));
          }
          if (!found) {
            return null;
          }
          if (found.property.is === 'value' && !found.offer) {
            // an expression that is still empty: read as if its first letter stood there
            const { o, at, property } = found;
            const { text } = o.doc;
            if (
              valueKind(property.property) !== 'expression' ||
              by === '(' ||
              by === ',' ||
              text.slice(property.start, at).trim() ||
              /^[^\r\n;}]*\S/.test(text.slice(at, property.end))
            ) {
              return null;
            }
            // Read on its own: an edit changes the tree of a document in place. That costs a full reading, once, while the value is empty.
            const copy = new CalDocument(`${text.slice(0, at)}x${text.slice(at)}`);
            const names = completion(copy, new Meanings(copy, index), index, at);
            if (!names) {
              return null;
            }
            const { list, more } = entries(names, index);
            return offers(
              o,
              at,
              [
                ...valuesOf(property.property, property.element).map((name) => ({ name })),
                ...list.filter((e) => e.name !== 'TRUE' && e.name !== 'FALSE'),
              ],
              at,
              at,
              false,
              more || !ready,
            );
          }
          if (found.property.is === 'name' && by) {
            return null;
          }
          const { o, at, property, offer } = found;
          if (property.is === 'name') {
            return offers(o, at, propertyEntries(o.doc, property), property.start, property.end, false, false);
          }
          const { list, more } = valueEntries(o.doc, offer!, !/view/i.test(property.property), index);
          return offers(
            o,
            at,
            list,
            offer!.start,
            offer!.end,
            false,
            more || !ready || offer!.words.length > 0 || offer!.typed.includes(' '),
          );
        }
      }
      if (by === '=') {
        return null;
      }
      // Nothing to show may only mean that the object has not been read yet (Q-PER-5).
      const wait = now && !now.found.objects && !now.found.unseen ? 0 : WAIT;
      const edits = now?.o.edits;
      const ready = await index.ready(wait);
      if (token.isCancellationRequested) {
        return null;
      }
      if (wait || !now || now.o.edits !== edits) {
        now = ask();
      }
      // A bracket or a comma opens the list only where a field must stand; one colon says nothing.
      if (
        !now ||
        ((by === '(' || by === ',') && now.found.after !== 'argument') ||
        (by === ':' && now.found.after !== 'colons')
      ) {
        return null;
      }
      const { o, found, at } = now;
      const { list, more } = entries(found, index);
      list.push(...statements(o.doc, found), ...undeclared(o.doc, found, index, at));
      return offers(
        o,
        at,
        list,
        found.start,
        found.end,
        found.quoted,
        more || found.after === 'nothing' || (!ready && (found.unseen || found.objects !== undefined)),
      );
    },
  );
  /** The parameters of the call that is being written (F-SIG-1, F-SIG-2). */
  connection.onSignatureHelp(async ({ textDocument: { uri }, position }, token): Promise<SignatureHelp | null> => {
    const ask = () => {
      const o = open.get(uri);
      return o && signature(o.doc, o.meanings(index), index, o.offset(position));
    };
    let found = ask();
    if (!found && !(await index.ready(0))) {
      await index.ready(WAIT);
      if (token.isCancellationRequested) {
        return null;
      }
      found = ask();
    }
    if (!found) {
      return null;
    }
    let label = `${found.name}(`;
    const parameters = found.parameters.map((p, i) => {
      if (i) {
        label += '; ';
      }
      const from = label.length;
      label += p.text;
      return { label: [from, label.length] as [number, number], documentation: p.note };
    });
    label += `)${found.returns ? ` : ${found.returns}` : ''}`;
    const m = found.of.meaning;
    const about =
      m.is === 'function'
        ? `Function of ${titleOf(m.object)}`
        : m.is === 'platform function'
          ? m.function.description
          : undefined;
    return {
      signatures: [{ label, parameters, documentation: about }],
      activeSignature: 0,
      activeParameter: found.active,
    };
  });
  connection.onCompletionResolve((chosen) => {
    const [id, n] = chosen.data as [number, number];
    const property = id === offered.id ? offered.list[n]?.property : undefined;
    if (property) {
      return {
        ...chosen,
        documentation: {
          kind: MarkupKind.Markdown,
          value: propertyText(property, valuesOf(property.name, offered.list[n].element ?? '')),
        },
      };
    }
    const o = open.get(offered.uri);
    const name = id === offered.id ? asBinding(offered.list[n]) : undefined;
    if (!o || !name) {
      return chosen;
    }
    const [part] = o.meanings(index).parts(offered.at, offered.at);
    const value =
      part &&
      hover(name, { doc: o.doc, complete: true, whole, find: (type) => findObject(index, part.declared, type) });
    return value ? { ...chosen, documentation: { kind: MarkupKind.Markdown, value } } : chosen;
  });
  /** Every use in this document, in pieces (Q-PER-4). Undefined when it is no longer wanted. */
  async function usesIn(
    uri: string,
    wanted: unknown,
    words: string[],
    stopped: () => boolean,
  ): Promise<Binding[] | undefined> {
    const o = open.get(uri);
    const found: Binding[] = [];
    if (!o) {
      return found;
    }
    const { edits } = o;
    let since = performance.now();
    for (const some of o.meanings(index).uses(wanted, words)) {
      found.push(...some);
      if (performance.now() - since < SLICE) {
        continue;
      }
      await new Promise(setImmediate);
      if (stopped() || o.edits !== edits || open.get(uri) !== o) {
        return undefined;
      }
      since = performance.now();
    }
    return found;
  }
  connection.onReferences(async ({ textDocument: { uri }, position, context: { includeDeclaration } }, token) => {
    const stopped = () => token.isCancellationRequested;
    const found = await nameAt(uri, position, stopped);
    const wanted = found && identity(found.name);
    if (!found || wanted === undefined) {
      return [];
    }
    const words = spellings(found.name);
    const shared = typeof wanted === 'string' && isShared(found.name);
    const all: Location[] = [];
    if (!shared) {
      // it is known in this object only
      const o = found.o;
      const uses = await usesIn(uri, wanted, words, stopped);
      for (const b of (uses ?? []).sort((a, b) => a.start - b.start)) {
        if (!b.declares || includeDeclaration) {
          all.push({ uri, range: o.range(b.start, b.end) });
        }
      }
      if (!uses && !stopped()) {
        connection.window.showInformationMessage('C/AL: The text has changed during the search. Please search again.');
      }
      return all;
    }
    for (const { place, how } of (await everywhere(uri, { identity: wanted, words }, 'Looking for uses', stopped))
      .found) {
      if (!(how & 1) || includeDeclaration) {
        all.push(place);
      }
    }
    return all;
  });
  /** Looks in the whole workspace, what is open first, and says when the list is not complete. */
  async function everywhere(uri: string, wanted: Omit<Search, 'open'>, title: string, stopped: () => boolean) {
    // Texts that are open go along as they are now: somebody may go on typing (Q-PER-4).
    const documents = [
      uri,
      ...[...open.keys()].filter((u) => u !== uri && u.startsWith('file:') && fileOf(u) !== fileOf(uri)).sort(),
    ];
    const address = new Map(documents.map((u) => [fileOf(u), u]));
    const texts = new Map(documents.map((u) => [fileOf(u), open.get(u)!.doc.text]));
    const found: { place: Location; file: string; how: number; word?: string; row?: string }[] = [];
    const complete = await index.ready(WAIT);
    const progress = longWork(connection, title, canProgress, patience);
    const { uses, failed } = await usesInFiles(
      index,
      seeker,
      { ...wanted, open: texts },
      () => stopped() || progress.stopped(),
      progress.report,
    );
    progress.done();
    const place = new Map([...address.keys()].map((f, i) => [f, i]));
    const order = (f: string) => place.get(f) ?? documents.length;
    for (const { file, places } of uses.sort((a, b) => order(a.file) - order(b.file) || (a.file < b.file ? -1 : 1))) {
      for (const [line, character, length, how, word, row] of places.sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
        found.push({
          place: {
            uri: address.get(file) ?? uriOf(file),
            range: { start: { line, character }, end: { line, character: character + length } },
          },
          file,
          how,
          word,
          row,
        });
      }
    }
    const lost = failed + index.status.failed;
    if ((!complete && local().length) || lost || progress.stopped()) {
      connection.window.showInformationMessage(
        `C/AL: This list is not complete: ${lost ? `${lost} ${lost === 1 ? 'file' : 'files'} could not be read` : progress.stopped() ? 'the search was stopped' : 'the workspace has not been read completely'}.`,
      );
    }
    return { found };
  }
  /** Who inserts, modifies, deletes or reads the table at the cursor (F-NAV-11). */
  connection.onRequest(
    'cal/recordCalls',
    async ({ uri, position }: { uri: string; position: { line: number; character: number } }, token) => {
      const named = await nameAt(uri, position, () => token.isCancellationRequested);
      const o = open.get(uri);
      if (!o) {
        return null;
      }
      const at = o.offset(position);
      const [part] = o.meanings(index).parts(at, at);
      const table = tableAt(named?.name, part?.declared, index);
      if (!table) {
        return null;
      }
      const { found } = await everywhere(
        uri,
        { ...callsOn(table), number: table, rows: true },
        'Looking for calls',
        () => token.isCancellationRequested,
      );
      const known = index.object('Table', table);
      return {
        table: known ? titleOf(known) : `Table ${table}`,
        calls: found.map(({ place, file, how, word, row }) => {
          const { object, function: inside } = index.around(file, place.range.start.line);
          const name = word!.replaceAll('"', '').toUpperCase();
          return {
            place,
            name,
            does: RECORD_CALLS.get(name)!,
            row: row!,
            temporary: !!(how & 4),
            object: object ? titleOf(object) : '',
            function: inside?.name,
          };
        }),
      };
    },
  );
  /** From a publisher to its subscribers (F-NAV-3). */
  connection.onImplementation(async ({ textDocument: { uri }, position }, token) => {
    const found = await nameAt(uri, position, () => token.isCancellationRequested);
    if (!found) {
      return null;
    }
    await index.ready(WAIT);
    return subscribers(found.name.meaning, index).map(whereIs);
  });
  /** Events are linked in the attribute only, so nothing in the publisher's text shows who listens (DCL-046, F-LNS-2). */
  connection.onCodeLens(({ textDocument: { uri } }) => {
    const o = open.get(uri);
    if (!o || !lenses.events) {
      return [];
    }
    const found: CodeLens[] = [];
    for (const object of o.declared()) {
      for (const f of object.functions) {
        const range = o.range(f.at, f.at + f.name.length);
        if (f.publishes) {
          const to = index.subscribers(object.type, object.id, object.name, f.name).map(whereIs);
          found.push({
            range,
            command: {
              title: to.length === 1 ? '1 subscriber' : `${to.length} subscribers`,
              command: 'cal.showPlaces',
              arguments: [uri, range.start, to],
            },
          });
        } else if (f.subscribes) {
          const { type, object: which, event } = f.subscribes;
          const kind = objectWord(type);
          const publisher = !kind
            ? undefined
            : /^\d+$/.test(which)
              ? index.object(kind, Number(which))
              : index.named(kind, which);
          const declared = publisher?.functions.find((p) => fold(p.name) === fold(event));
          const to =
            declared && publisher
              ? places({ is: 'function', object: publisher, function: declared }, index, {
                  uri,
                  range: (a, b) => o.range(a, b),
                })
              : publisher
                ? places(
                    { is: 'object', type: publisher.type, object: publisher, name: publisher.name, id: publisher.id },
                    index,
                    { uri, range: (a, b) => o.range(a, b) },
                  )
                : [];
          found.push({
            range,
            command: {
              title: `${event} of ${publisher ? titleOf(publisher) : `${type} ${which}`}`,
              command: to.length ? 'cal.showPlaces' : '',
              arguments: [uri, range.start, to],
            },
          });
        }
      }
    }
    return found;
  });
  let told = 0;
  connection.onDefinition(async ({ textDocument: { uri }, position }, token) => {
    const found = await nameAt(uri, position, () => token.isCancellationRequested);
    if (!found) {
      return null;
    }
    const to = places(found.name.meaning, index, { uri, range: (a, b) => found.o.range(a, b) });
    if (!to.length && !found.complete && index.busy && Date.now() - told > 10_000) {
      told = Date.now();
      connection.window.showInformationMessage('C/AL: The workspace is still being read. Try again when that is done.');
    }
    return to;
  });
  connection.onTypeDefinition(async ({ textDocument: { uri }, position }, token) => {
    const found = await nameAt(uri, position, () => token.isCancellationRequested);
    const [part] = found ? found.o.meanings(index).parts(found.name.start, found.name.end) : [];
    if (found && part && !found.complete && !findObject(index, part.declared, found.name.type)) {
      await index.ready(WAIT);
    }
    return found && part
      ? typePlaces(found.name, part.declared, index, { uri, range: (a, b) => found.o.range(a, b) })
      : null;
  });
  connection.onWorkspaceSymbol(async ({ query }, token) => {
    await index.ready(WAIT);
    return token.isCancellationRequested
      ? []
      : (await search(index, query, true, () => token.isCancellationRequested)).map(symbol);
  });
  /** For *Go to object* (F-WSP-6). */
  connection.onRequest('cal/objects', async ({ query }: { query: string }, token) => ({
    complete: await index.ready(0),
    objects: (await search(index, query, false, () => token.isCancellationRequested)).map((h) => ({
      title: titleOf(h.object),
      location: symbol(h).location,
    })),
  }));

  // ---- colours, hints and occurrences: what is known now, without waiting for the index (Q-PER-5)

  let shown = -1;
  let settling: NodeJS.Timeout | undefined;
  /** What other files say has changed, so names here may mean something else now. */
  function again() {
    if (settling || !(canRecolour || canHintAgain || canCountAgain)) {
      return;
    }
    settling = setTimeout(() => {
      settling = undefined;
      const now = index.now();
      if (now === shown || !open.size) {
        return;
      }
      shown = now;
      if (canRecolour) {
        connection.languages.semanticTokens.refresh();
      }
      if (canHintAgain) {
        void connection.languages.inlayHint.refresh();
      }
      if (canCountAgain) {
        void connection.sendRequest('workspace/codeLens/refresh');
      }
    }, SETTLE);
  }
  connection.languages.semanticTokens.onRange(({ textDocument: { uri }, range }) => {
    const o = open.get(uri);
    const tokens = new SemanticTokensBuilder();
    if (!o) {
      return tokens.build();
    }
    let line = -1;
    let column = 0;
    for (const b of o.meanings(index).between(o.offset(range.start), o.offset(range.end))) {
      const c = colour(b, o.doc.text.slice(b.start, b.end), ranges);
      const at = o.lines.position(b.start);
      // No name goes over the end of a line, and two at one place would break the colours of the whole file.
      if (
        !c ||
        at.line < line ||
        (at.line === line && at.character < column) ||
        o.lines.position(b.end).line !== at.line
      ) {
        continue;
      }
      tokens.push(
        at.line,
        at.character,
        b.end - b.start,
        COLOURS.indexOf(c.type),
        c.shades.reduce((bits, s) => bits | (1 << SHADES.indexOf(s)), 0),
      );
      line = at.line;
      column = at.character + b.end - b.start;
    }
    return tokens.build();
  });
  connection.languages.inlayHint.on(({ textDocument: { uri }, range }) => {
    const o = open.get(uri);
    if (!o) {
      return [];
    }
    const found: InlayHint[] = [];
    for (const h of hints(o.doc, o.meanings(index), o.offset(range.start), o.offset(range.end), wanted)) {
      const [location] =
        h.of?.meaning.is === 'object' ? places(h.of.meaning, index, { uri, range: (a, b) => o.range(a, b) }) : [];
      found.push({
        position: o.lines.position(h.at),
        label: location ? [{ value: h.text, location }] : h.text,
        ...(h.before ? { paddingRight: true } : { paddingLeft: true }),
      });
    }
    return found;
  });
  connection.onDocumentHighlight(async ({ textDocument: { uri }, position }, token): Promise<DocumentHighlight[]> => {
    const o = open.get(uri);
    if (!o) {
      return [];
    }
    const { edits } = o;
    const offset = o.offset(position);
    const words = pairs(o.doc, offset);
    if (words) {
      return words.map((w) => ({ range: o.range(w.start, w.start + w.node.width), kind: DocumentHighlightKind.Text }));
    }
    const meanings = o.meanings(index);
    const name = meanings.at(offset);
    const found: DocumentHighlight[] = [];
    // An empty list: with none at all the editor would mark every word that looks the same.
    if (!name) {
      return [];
    }
    let since = performance.now();
    for (const some of meanings.same(name)) {
      for (const b of some) {
        found.push({
          range: o.range(b.start, b.end),
          kind: b.declares
            ? DocumentHighlightKind.Text
            : b.writes
              ? DocumentHighlightKind.Write
              : DocumentHighlightKind.Read,
        });
      }
      if (performance.now() - since < SLICE) {
        continue;
      }
      await new Promise(setImmediate);
      if (token.isCancellationRequested || o.edits !== edits || open.get(uri) !== o) {
        return [];
      }
      since = performance.now();
    }
    return found;
  });

  /** For the problem report (F-WSP-13): numbers only, no names and no source text. */
  connection.onRequest('cal/state', () => ({
    index: index.status,
    open: [...open.values()].map((o) => ({
      characters: o.doc.text.length,
      lines: o.lines.count,
      problems: o.doc.problems().length,
      notUnderstood: o.doc.gaps(),
      lastRead: o.doc.lastParse,
    })),
  }));
  connection.onShutdown(() => {
    clearTimeout(settling);
    index.stop();
  });
  connection.listen();
}

if (process.env.VITEST === undefined) {
  serve(
    createConnection(ProposedFeatures.all),
    join(dirname(process.argv[1]), 'worker.js'),
    join(dirname(process.argv[1]), 'seeker.js'),
  );
}
