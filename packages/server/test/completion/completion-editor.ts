// What the tests of completion share: an editor with one document, which each question replaces.
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, expect } from 'vitest';
import type {
  CompletionItem,
  CompletionList,
  Hover,
  Position,
  SignatureHelp,
  SignatureInformation,
  TextEdit,
} from 'vscode-languageserver/node';
import { MANY_TABLES, TABLES, yardWith } from './completion-fixtures.ts';
import {
  connectEditor,
  initialize,
  makeTemporaryFolder,
  openDocument,
  readCursor,
  waitUntilRead,
  withCrLf,
} from '../editor.ts';

const folder = makeTemporaryFolder();
const textDocument = { uri: pathToFileURL(join(folder, 'unit.cal')).href };
const editor = connectEditor();
editor.listen();
let version = 1;
let triggerCharacters: string[] = [];

beforeAll(async () => {
  writeFileSync(join(folder, 'tables.txt'), withCrLf(TABLES));
  writeFileSync(join(folder, 'many.txt'), MANY_TABLES);
  const { capabilities } = await initialize(editor, [folder], {
    textDocument: { completion: { completionItem: { snippetSupport: true } } },
  });
  triggerCharacters = capabilities.completionProvider!.triggerCharacters!;
  await editor.sendNotification('initialized', {});
  await openDocument(editor, textDocument.uri, yardWith(''));
  await waitUntilRead(editor);
});
afterAll(() => {
  editor.dispose();
  rmSync(folder, { recursive: true, force: true });
});

/** Puts this text into the document, and gives back where its cursor stands. */
export async function show(marked: string): Promise<{ text: string; position: Position }> {
  const shown = readCursor(marked);
  await editor.sendNotification('textDocument/didChange', {
    textDocument: { ...textDocument, version: ++version },
    contentChanges: [{ text: shown.text }],
  });
  return shown;
}

/** The answer to a question about a position of the text that is shown. */
export const askAt = <Answer>(method: string, position: Position, more: object = {}) =>
  editor.sendRequest<Answer>(method, { textDocument, position, ...more });

export const resolveItem = (item: CompletionItem) => editor.sendRequest<CompletionItem>('completionItem/resolve', item);

/** The list at the cursor, after the user asked for it or typed `triggerCharacter`. */
export async function listAt(marked: string, triggerCharacter?: string): Promise<CompletionList | null> {
  const { position } = await show(marked);
  if (triggerCharacter) {
    expect(triggerCharacters).toContain(triggerCharacter);
  }
  const context = triggerCharacter ? { triggerKind: 2, triggerCharacter } : { triggerKind: 1 };
  return askAt<CompletionList | null>('textDocument/completion', position, { context });
}
export const itemsAt = async (marked: string, triggerCharacter?: string) =>
  (await listAt(marked, triggerCharacter))?.items ?? [];
export const labelsAt = async (marked: string, triggerCharacter?: string) =>
  labelsOf(await itemsAt(marked, triggerCharacter));

/** The items at the cursor in a line of code. */
export const itemsInCode = (line: string, triggerCharacter?: string) => itemsAt(yardWith(line), triggerCharacter);
export const labelsInCode = async (line: string, triggerCharacter?: string) =>
  labelsOf(await itemsInCode(line, triggerCharacter));

export const labelsOf = (items: CompletionItem[]) => items.map((item) => item.label);
/** What the list says about where a name comes from. */
export const originOf = (item: CompletionItem | undefined) => item?.labelDetails?.description;
export const withLabel = (items: CompletionItem[], label: string) => items.find((item) => item.label === label);

/** What an item writes into the text. */
export function editOf(item: CompletionItem | undefined): TextEdit {
  const edit = item?.textEdit;
  if (!edit || !('range' in edit)) {
    throw new Error(`${item?.label ?? 'an item that is missing'} changes nothing`);
  }
  return edit;
}

/** The line of code after the item with this label was accepted. */
export async function acceptInCode(line: string, label: string): Promise<string> {
  const { text, position } = readCursor(yardWith(line));
  const item = withLabel(await itemsInCode(line), label);
  if (!item) {
    return `no ${label}`;
  }
  const { range, newText } = editOf(item);
  const shown = text.split('\n')[range.start.line];
  expect(range.end.line).toBe(range.start.line);
  // The editor drops what does not begin like the typed part.
  const typed = shown.slice(range.start.character, position.character);
  expect(item.filterText!.toLowerCase().startsWith(typed.toLowerCase()), `${item.filterText} for ${typed}`).toBe(true);
  return (shown.slice(0, range.start.character) + newText + shown.slice(range.end.character)).trim();
}

/** The lines that change when the item with this label is accepted: `-` gone, `+` new. */
export async function changesOnAccept(marked: string, label: string): Promise<string[]> {
  const { text } = readCursor(marked);
  const item = withLabel(await itemsAt(marked), label);
  if (!item) {
    return [`no ${label}`];
  }
  const before = text.split('\n');
  const after = applyTextEdits(text, [editOf(item), ...(item.additionalTextEdits ?? [])]).split('\n');
  return [
    ...before.filter((line) => !after.includes(line)).map((line) => `-${line}`),
    ...after.filter((line) => !before.includes(line)).map((line) => `+${line}`),
  ];
}

function applyTextEdits(text: string, edits: TextEdit[]): string {
  const lines = text.split('\n');
  const offsetOf = ({ line, character }: Position) =>
    lines.slice(0, line).reduce((length, before) => length + before.length + 1, 0) + character;
  // From the end, so that no edit moves the place of the next one.
  return edits
    .toSorted((a, b) => offsetOf(b.range.start) - offsetOf(a.range.start))
    .reduce(
      (changed, { range, newText }) =>
        changed.slice(0, offsetOf(range.start)) + newText + changed.slice(offsetOf(range.end)),
      text,
    );
}

/** The signature at the cursor in a line of code, with the parameter that is being written in ‹›. */
export const signatureInCode = async (line: string): Promise<string | null> =>
  (await signaturesAt(yardWith(line)))[0] ?? null;

/** All signatures at the cursor, the likeliest first. */
export async function signaturesAt(marked: string): Promise<string[]> {
  const { position } = await show(marked);
  const help = await askAt<SignatureHelp | null>('textDocument/signatureHelp', position);
  return help ? help.signatures.map((signature) => withActive(signature, help.activeParameter)) : [];
}

function withActive({ label, parameters }: SignatureInformation, index: SignatureHelp['activeParameter']): string {
  const active = parameters?.[index!]?.label as [start: number, end: number] | undefined;
  if (!active) {
    return label;
  }
  const [start, end] = active;
  return `${label.slice(0, start)}‹${label.slice(start, end)}›${label.slice(end)}`;
}

/** The text of the hover at the cursor. */
export async function hoverAt(marked: string): Promise<string | undefined> {
  const { position } = await show(marked);
  const hover = await askAt<Hover | null>('textDocument/hover', position);
  return (hover?.contents as { value: string } | undefined)?.value;
}
