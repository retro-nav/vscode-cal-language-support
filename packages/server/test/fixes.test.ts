// Quick fixes (specs/004-checking.md: D9; F-REF-3, FMT-060). Every fix is applied, and the text is judged again.
import { CalDocument, Meanings, applyEdits, declarations, fixesAt, fixesOf, problemsToReport } from '@cal/core';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { CodeAction, TextDocumentEdit } from 'vscode-languageserver/node';
import { connectEditor, initialize, openDocument, positionOf, withCrLf } from './editor.ts';

const BOAT = `OBJECT Table 50000 Boat
{
  FIELDS
  {
    { 1   ;   ;No.                 ;Code20         }
    { 2   ;   ;Sail Area           ;Decimal        }
  }
  CODE
  {
    [Integration(TRUE)]
    LOCAL PROCEDURE OnSink@1(VAR Boat@1000 : Record 50000;Depth@1001 : Decimal;VAR IsHandled@1002 : Boolean);
    BEGIN
    END;

    BEGIN
    END.
  }
}
`;
const codeunit = (routine: string) =>
  withCrLf(`OBJECT Codeunit 50001 Harbour
{
  CODE
  {
${routine
  .split('\n')
  .map((line) => (line ? `    ${line}` : line))
  .join('\n')}

    BEGIN
    END.
  }
}
`);
const inFunction = (...statements: string[]) =>
  codeunit(`PROCEDURE Go@1(Depth@1000 : Decimal);
VAR
  Boat@1001 : Record 50000;
  Total@1002 : Integer;
BEGIN
${statements.map((statement) => `  ${statement}`).join('\n')}
END;`);

function read(text: string, boat = BOAT) {
  const doc = new CalDocument(text);
  const objects = [...declarations(doc), ...declarations(new CalDocument(boat))];
  const workspace = {
    object: (type: string, id: number) => objects.find((object) => object.type === type && object.id === id),
    named: (type: string, name: string) => objects.find((object) => object.type === type && object.name === name),
  };
  const meanings = new Meanings(doc, workspace);
  const ofMeaning = [...problemsToReport(doc, meanings)].flat();
  const ofSyntax = doc.problems().map(({ code, start, width }) => ({ code, start, end: start + width }));
  return { doc, meanings, workspace, problems: [...ofSyntax, ...ofMeaning] };
}
/** All fixes for the problems of a text: what they are called, and the text afterwards. */
function fixesFor(text: string): Map<string, string> {
  const { doc, meanings, workspace, problems } = read(text);
  const fixes = problems.flatMap((problem) => fixesOf(doc, meanings, workspace, problem));
  return new Map(fixes.map(({ title, edits }) => [title, applyEdits(text, edits.toReversed())]));
}
function fixesHere(text: string, word: string, boat = BOAT): Map<string, string> {
  const { doc, meanings } = read(text, boat);
  const fixes = fixesAt(doc, meanings, text.indexOf(word));
  return new Map(fixes.map(({ title, edits }) => [title, applyEdits(text, edits.toReversed())]));
}
const problemsIn = (text: string) =>
  read(text)
    .problems.map(({ code }) => code)
    .filter((code) => !code.startsWith('unused'));

test('D9, STM-002: the semicolon before ELSE goes, and nothing else', () => {
  const wrong = inFunction('IF Total = 1 THEN', '  Total := 2;', 'ELSE', '  Total := 3;');
  const right = inFunction('IF Total = 1 THEN', '  Total := 2', 'ELSE', '  Total := 3;');
  expect([...fixesFor(wrong)]).toEqual([['Remove the semicolon', right]]);
  expect(problemsIn(right)).toEqual([]);
});

test.each([
  ['Total = 1 AND Depth = 2', '(Total = 1) AND (Depth = 2)'],
  ['Total = 1 AND Depth > 2 OR Total < 3', '(Total = 1) AND (Depth > 2) OR (Total < 3)'],
  ['Total + 1 = 2 OR Boat.FIND', '(Total + 1 = 2) OR Boat.FIND'],
  [`Boat."No." <> '' AND Total IN [1..3]`, `(Boat."No." <> '') AND (Total IN [1..3])`],
])('D9, EXP-001: %s gets parentheses', (wrong, right) => {
  const fixes = [...fixesHere(inFunction(`IF ${wrong} THEN;`), wrong)];
  expect(fixes).toEqual([['Put each comparison in parentheses', inFunction(`IF ${right} THEN;`)]]);
  expect(problemsIn(fixes[0][1])).toEqual([]);
});

test.each([
  '(Total = 1) AND (Depth = 2)',
  'NOT Total = 1 AND Depth = 2',
  'Total = 1',
  'Unknown = Other AND Third',
  'Boat.FIND = Boat.FIND AND Boat.FIND',
])('EXP-001, SEM-100: %s is left alone', (condition) => {
  expect(fixesHere(inFunction(`IF ${condition} THEN;`), condition).size).toBe(0);
});

test.each([
  ['Weight := Boat."Sail Area";', 'Decimal'],
  ['Weight := Depth * 2;', 'Decimal'],
  ['Weight := Boat."No.";', 'Code[20]'],
  [`IF Weight = 'x' THEN;`, 'Text'],
  ['IF Weight THEN;', 'Boolean'],
  ['IF NOT Weight THEN;', 'Boolean'],
  ['FOR Weight := 1 TO 2 DO;', 'Integer'],
  ['Weight := Boat;', 'Record 50000'],
  ['Go(Weight);', 'Decimal'],
])('D9, DCL-004: %s declares Weight as %s', (statement, type) => {
  const text = inFunction(statement);
  const right = text.replace('Total@1002 : Integer;', `Total@1002 : Integer;\r\n      Weight@1003 : ${type};`);
  expect([...fixesFor(text)]).toEqual([[`Declare Weight as a local variable: ${type}`, right]]);
  expect(problemsIn(right)).toEqual([]);
});

test.each([
  'Weight(1);',
  'Weight.FIND;',
  'Boat.SETRANGE(Weight);',
  'Total := Boat.Weight;',
  'MESSAGE(FORMAT(Weight));',
])('SEM-100: nobody knows what %s needs', (statement) => {
  expect(problemsIn(inFunction(statement))).toEqual(['unknown-name']);
  expect(fixesFor(inFunction(statement)).size).toBe(0);
});

test('D9, LEX-002: a misspelt name becomes one that is there, with quotes where it needs them', () => {
  const total = fixesFor(inFunction('Totl := 1;'));
  expect(total.get('Change to Total')).toBe(inFunction('Total := 1;'));
  const area = fixesFor(inFunction('Boat."Sial Area" := 1;'));
  expect([...area]).toEqual([['Change to "Sail Area"', inFunction('Boat."Sail Area" := 1;')]]);
  const called = [...fixesFor(inFunction('Boat.FINDSTE;'))];
  expect(called).toEqual([['Change to FINDSET', inFunction('Boat.FINDSET;')]]);
});

const subscriber = (parameters: string, body = '') =>
  codeunit(`[EventSubscriber(Table,50000,OnSink)]
LOCAL PROCEDURE Sunk@1(${parameters});
BEGIN
${body}END;`);

test('D9, DCL-041, DCL-047: a subscriber takes over the parameters of its publisher', () => {
  const all = 'VAR Boat@1000 : Record 50000;Depth@1001 : Decimal;VAR IsHandled@1002 : Boolean';
  const fixed = (parameters: string, body?: string) =>
    fixesHere(subscriber(parameters, body), 'PROCEDURE Sunk').get('Take over the parameters of OnSink');
  expect(fixed('')).toBe(subscriber(all));
  expect(fixed('VAR Boat@1000 : Record 50000;Depth@1001 : Integer;IsHandled@1002 : Boolean')).toBe(subscriber(all));
  expect(fixed(all)).toBeUndefined();
  expect(fixed('Speed@1000 : Integer', '  Speed := 1;\n')).toBeUndefined();
  expect(fixesHere(subscriber(''), 'BEGIN').size).toBe(0);
});

test('D9, DCL-042, FMT-052: the sender of an event and the numbers of parameters stay', () => {
  const fixes = fixesHere(subscriber('VAR Sender@7 : Record 50000;IsHandled@9 : Boolean'), 'PROCEDURE Sunk');
  const right =
    'VAR Sender@7 : Record 50000;VAR Boat@1000 : Record 50000;Depth@1001 : Decimal;VAR IsHandled@9 : Boolean';
  expect([...fixes.values()]).toEqual([subscriber(right)]);
});

test('DCL-042, SEM-100: a parameter that may be a global of the publisher is not thrown away', () => {
  const open = BOAT.replace('[Integration(TRUE)]', '[Integration(TRUE,TRUE)]');
  expect(fixesHere(subscriber('Speed@1000 : Integer'), 'PROCEDURE Sunk', open).size).toBe(0);
  expect(fixesHere(subscriber('Speed@1000 : Integer'), 'PROCEDURE Sunk').size).toBe(1);
});

test('D9, DCL-043: a subscriber of a table event takes over the parameters of the platform', () => {
  const text = subscriber('').replace('OnSink', 'OnAfterInsertEvent');
  const [fixed] = fixesHere(text, 'PROCEDURE Sunk').values();
  expect(fixed).toContain('Sunk@1(VAR Rec@1000 : Record 50000;RunTrigger@1001 : Boolean);');
});

const editor = connectEditor();
editor.listen();
beforeAll(async () => {
  await initialize(editor, []);
});
afterAll(() => editor.dispose());

test('F-REF-3: the editor gets the fix with the problem that it repairs', async () => {
  const uri = 'untitled:fixes';
  const text = inFunction('IF Total = 1 THEN', '  Total := 2;', 'ELSE', '  Total := 3;');
  await openDocument(editor, uri, text);
  const start = positionOf(text.split('\r\n'), 'Total := 2;', ';');
  const range = { start, end: { ...start, character: start.character + 1 } };
  const diagnostic = { range, code: 'semicolon-before-else', message: '' };
  const ask = (only?: string[]) =>
    editor.sendRequest<CodeAction[]>('textDocument/codeAction', {
      textDocument: { uri },
      range,
      context: { diagnostics: [diagnostic], only },
    });
  const [action] = await ask();
  expect(action).toMatchObject({ title: 'Remove the semicolon', kind: 'quickfix', diagnostics: [diagnostic] });
  const change: TextDocumentEdit = { textDocument: { uri, version: 1 }, edits: [{ range, newText: '' }] };
  expect(action.edit?.documentChanges).toEqual([change]);
  expect(await ask(['refactor'])).toEqual([]);
});
