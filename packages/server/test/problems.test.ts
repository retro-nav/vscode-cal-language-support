// Problems that depend on what names mean: when they are shown, and when they are not.
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, expect, test } from 'vitest';
import {
  type Diagnostic,
  DiagnosticSeverity,
  DiagnosticTag,
  type PublishDiagnosticsParams,
} from 'vscode-languageserver/node';
import { connectEditor, initialize, lineWith, makeTemporaryFolder, openDocument, waitUntilRead } from './editor.ts';

const folder = makeTemporaryFolder();
const editor = connectEditor();
const published = new Map<string, PublishDiagnosticsParams>();
editor.onNotification('textDocument/publishDiagnostics', (params: PublishDiagnosticsParams) => {
  published.set(params.uri, params);
});
editor.listen();

const PIER = `OBJECT Codeunit 50001 Pier
{
  CODE
  {
    PROCEDURE Moor@1(Rope@1000 : Integer);
    BEGIN
    END;

    BEGIN
    END.
  }
}
`;
const harbour = (...lines: string[]) => `OBJECT Codeunit 50000 Harbour
{
  CODE
  {
    PROCEDURE Calls@1();
    VAR
      Pier@1000 : Codeunit 50001;
      Total@1001 : Integer;
    BEGIN
${lines.map((line) => `      ${line}\n`).join('')}    END;

    BEGIN
    END.
  }
}
`;
const uriOf = (name: string) => pathToFileURL(join(folder, name)).href;
const diagnosticsOf = (uri: string) => published.get(uri)?.diagnostics ?? [];
const isFaded = ({ severity }: Diagnostic) => severity === DiagnosticSeverity.Hint;
const errorsOf = (uri: string) => diagnosticsOf(uri).filter((diagnostic) => !isFaded(diagnostic));
const codesOf = (uri: string) => errorsOf(uri).map(({ code }) => code);
/** Longer than the search waits for a pause in typing. */
const untilSearched = () => delay(700);
const waitFor = (uri: string, codes: string[]) => expect.poll(() => codesOf(uri), { timeout: 5000 }).toEqual(codes);
const change = (uri: string, version: number, line: number, text: string) =>
  editor.sendNotification('textDocument/didChange', {
    textDocument: { uri, version },
    contentChanges: [{ range: { start: { line, character: 0 }, end: { line, character: 0 } }, text }],
  });

beforeAll(async () => {
  writeFileSync(join(folder, 'pier.txt'), PIER);
  await initialize(editor, [folder]);
  await editor.sendNotification('initialized', {});
  await waitUntilRead(editor);
});
afterAll(() => {
  editor.dispose();
  rmSync(folder, { recursive: true });
});

test('F-DIA-2, SEM-003, SEM-008: an error says what is wrong, on the right words, and leads to its rule', async () => {
  const uri = uriOf('errors.txt');
  const text = harbour('Totl := 1;', 'Pier.Moor;');
  await openDocument(editor, uri, text);
  await waitFor(uri, ['unknown-name', 'too-few-arguments']);
  const [name, call] = errorsOf(uri);
  const line = lineWith(text.split('\n'), 'Totl');
  expect(name).toMatchObject({
    severity: DiagnosticSeverity.Error,
    range: { start: { line, character: 6 }, end: { line, character: 10 } },
    message: "There is no 'Totl' that can be used here.",
  });
  expect(name.codeDescription?.href).toMatch(/\/10-compile-time-rules\.md$/);
  expect(call.message).toBe("Too few arguments: 'Moor' takes 1, and here: 0.");
});

test('Q-PER-1: while the user types, what was found stays and moves with the text; where the text changed, it goes', async () => {
  const uri = uriOf('typing.txt');
  const text = harbour('Totl := 1;', 'Lenght := 2;');
  const line = lineWith(text.split('\n'), 'Totl');
  await openDocument(editor, uri, text);
  await waitFor(uri, ['unknown-name', 'unknown-name']);
  await change(uri, 2, line, '\n');
  await editor.sendRequest('cal/state', {});
  expect(published.get(uri)).toMatchObject({ version: 2 });
  expect(errorsOf(uri).map(({ range }) => range.start.line)).toEqual([line + 1, line + 2]);
  await editor.sendNotification('textDocument/didChange', {
    textDocument: { uri, version: 3 },
    contentChanges: [
      { range: { start: { line: line + 1, character: 9 }, end: { line: line + 1, character: 10 } }, text: 'al' },
    ],
  });
  await editor.sendRequest('cal/state', {});
  expect(errorsOf(uri).map(({ range }) => range.start.line)).toEqual([line + 2]);
  await untilSearched();
  expect(codesOf(uri)).toEqual(['unknown-name']);
});

test('SEM-100: what another file declares counts at once, and nothing is said about an object that is not there', async () => {
  const [uri, other] = [uriOf('uses.txt'), uriOf('yard.txt')];
  const text = harbour('Yard.Paint(1,2);').replace('Pier@1000 : Codeunit 50001', 'Yard@1000 : Codeunit 50002');
  await openDocument(editor, uri, text);
  await untilSearched();
  expect(codesOf(uri)).toEqual([]);
  await openDocument(editor, other, PIER.replace('50001 Pier', '50002 Yard').replace('Moor', 'Paint'));
  await waitFor(uri, ['too-many-arguments']);
  await editor.sendNotification('textDocument/didClose', { textDocument: { uri: other } });
  await waitFor(uri, []);
});

test('F-DIA-7, FMT-061: a comment with a reason silences; without one it is marked itself, as a warning', async () => {
  const uri = uriOf('silent.txt');
  await openDocument(editor, uri, harbour('// cal-off unknown-name', 'Totl := 1;'));
  await waitFor(uri, ['incomplete-silencing', 'unknown-name']);
  expect(errorsOf(uri)[0].severity).toBe(DiagnosticSeverity.Warning);
  await editor.sendNotification('textDocument/didChange', {
    textDocument: { uri, version: 2 },
    contentChanges: [{ text: harbour('// cal-off unknown-name: comes with an add-in', 'Totl := 1;', 'Pier.Moor;') }],
  });
  await waitFor(uri, ['too-few-arguments']); // so it was searched
});

test('D5, D6, F-DIA-3: what has no effect is faded, and is no error', async () => {
  const uri = uriOf('faded.txt');
  await openDocument(editor, uri, harbour('Pier.Moor(1);', 'EXIT;', 'Pier.Moor(2);'));
  const faded = () => diagnosticsOf(uri).filter(isFaded);
  await expect
    .poll(() => faded().map(({ code }) => code), { timeout: 5000 })
    .toEqual(['unused-variable', 'unreachable-code']);
  expect(faded().every(({ tags }) => tags?.includes(DiagnosticTag.Unnecessary))).toBe(true);
  expect(codesOf(uri)).toEqual([]);
});

test('SEM-101: the old side of a comparison is not judged by what is true now', async () => {
  const [uri, current] = ['git:/old.txt', uriOf('current.txt')];
  await openDocument(editor, uri, harbour('Totl := 1;'));
  await openDocument(editor, current, `${harbour('Totl := 1;')}\n${' '.repeat(100)}`);
  await waitFor(current, ['unknown-name']);
  await untilSearched();
  expect(codesOf(uri)).toEqual([]);
});
