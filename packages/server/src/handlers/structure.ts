import { type Fold, type OutlineItem, type OutlineKind, folds, outline, selections } from '@cal/core';
import {
  type DocumentSymbol,
  type FoldingRange,
  FoldingRangeKind,
  type Position,
  type SelectionRange,
  SymbolKind,
} from 'vscode-languageserver/node';
import type { OpenDocument } from '../session/open-document.ts';
import type { Session } from '../session/session.ts';

const SYMBOL_KINDS: Record<OutlineKind, SymbolKind> = {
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
const FOLD_KINDS: Partial<Record<NonNullable<Fold['kind']>, FoldingRangeKind>> = {
  comment: FoldingRangeKind.Comment,
  region: FoldingRangeKind.Region,
};

/** Outline, folding and growing selections: what the text alone shows. */
export function registerStructure({ connection, documents }: Session) {
  connection.onDocumentSymbol(({ textDocument }) => {
    const document = documents.get(textDocument.uri);
    return document ? outline(document.doc).map((item) => toSymbol(document, item)) : [];
  });
  connection.onFoldingRanges(({ textDocument }) => {
    const document = documents.get(textDocument.uri);
    return document ? folds(document.doc, document.lines).map(toFoldingRange) : [];
  });
  connection.onSelectionRanges(({ textDocument, positions }) => {
    const document = documents.get(textDocument.uri);
    return document ? positions.map((position) => selectionAt(document, position)) : [];
  });
}

function toSymbol(document: OpenDocument, item: OutlineItem): DocumentSymbol {
  return {
    name: item.name,
    detail: item.detail,
    kind: SYMBOL_KINDS[item.kind],
    range: document.range(item.start, item.end),
    selectionRange: document.range(item.nameStart, item.nameEnd),
    children: item.children.map((child) => toSymbol(document, child)),
  };
}

function toFoldingRange({ start, end, kind }: Fold): FoldingRange {
  return { startLine: start, endLine: end, kind: kind && FOLD_KINDS[kind] };
}

function selectionAt(document: OpenDocument, position: Position): SelectionRange {
  let outer: SelectionRange | undefined;
  for (const { start, end } of selections(document.doc, document.offset(position)).reverse()) {
    outer = { range: document.range(start, end), parent: outer };
  }
  return outer ?? { range: { start: position, end: position } };
}
