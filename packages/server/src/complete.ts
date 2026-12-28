import type { CompletionItem, Range } from 'vscode-languageserver/node';
import { type Entry, completionItem } from './completion-entry.ts';

export { type Entry, type EntryList, type ItemContext, asBinding, completionItem } from './completion-entry.ts';
export { entries, undeclared } from './completion-names.ts';
export { propertyEntries, valueEntries } from './completion-properties.ts';
export { functions, statements } from './completion-snippets.ts';
export { types } from './completion-types.ts';

/** The old form of `completionItem`, until its caller uses the new one. */
export function item(entry: Entry, order: number, quoted: boolean, range: Range, data: unknown): CompletionItem {
  return completionItem(entry, { order, quoted, range, data });
}
