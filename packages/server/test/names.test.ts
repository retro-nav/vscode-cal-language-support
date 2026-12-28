// Hover, definition and search through the protocol, on a folder of files (specs/002-meaning.md, B1 to B10).
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PassThrough } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, expect, test } from 'vitest';
import {
  StreamMessageReader,
  StreamMessageWriter,
  createConnection,
  createProtocolConnection,
} from 'vscode-languageserver/node';
import { serve } from '../src/main.ts';

const BOAT = `OBJECT Table 50000 Boat
{
  PROPERTIES
  {
  }
  FIELDS
  {
    { 1   ;   ;No.                 ;Code10        ;CaptionML=[DEU=Nummer;ENU=Number] }
    { 2   ;   ;Code                ;Code10         }
    { 3   ;   ;Kind                ;Option        ;OptionString=[ ,Motor,Harbour] }
    { 4   ;   ;Harbour Code        ;Code10        ;TableRelation=IF (Kind=CONST(Motor)) Harbour WHERE (Open=CONST(Yes)) ELSE Ghost.No. }
    { 5   ;   ;Trips               ;Integer       ;FieldClass=FlowField;
                                                   CalcFormula=Count(Trip WHERE (Boat No.=FIELD(No.))) }
  }
  CODE
  {
    PROCEDURE Repaint@1(VAR Colour@1000 : Code[10];Times@1001 : Integer) : Boolean;
    BEGIN
      Code := Colour;
    END;

    BEGIN
    END.
  }
}
`;
const HARBOUR = `OBJECT Table 50001 Harbour
{
  FIELDS
  {
    { 1   ;   ;Code                ;Code10         }
    { 2   ;   ;Open                ;Boolean        }
  }
}
`;
const PAGE = `OBJECT Page 50010 Boat Card
{
  PROPERTIES
  {
    SourceTable=Table50000;
  }
  CONTROLS
  {
    { 1   ;0   ;Container ;
                ContainerType=ContentArea }
    { 2   ;1   ;Field     ;
                SourceExpr=Code }
  }
  CODE
  {
    VAR
      Name@1 : Text[30];
      Text001@2 : TextConst '@@@="%1 = the boat";DEU=%1 ist gesunken.;ENU=%1 has sunk.';
      Boat@3 : Record 50000;
      Ghost@4 : Record 50099;
      Code@5 : Text;

    LOCAL PROCEDURE Evaluate@2(Depth@1000 : Integer);
    BEGIN
      Evaluate(1);
    END;

    LOCAL PROCEDURE Sink@1(Name@1000 : Code[10];VAR Other@1001 : TEMPORARY Record 50000);
    BEGIN
      ERROR(Text001,Name);
      Boat.SETRANGE("No.",Name);
      IF Boat.Kind = Boat.Kind::Harbour THEN;
      IF Boat.Kind = 1 THEN;
      IF Boat.GET(Name) THEN;
      PAGE.RUN(DATABASE::Harbour);
      PAGE.RUN(50010);
      Ghost.Sail(Name);
      Boat."Harbour Code" := '';
      Boat.Trips := 0;
      Boat.Repaint(Name,1);
      Code := Rec.Code;
      Boat.Nothing;
    END;

    BEGIN
    END.
  }
}
`;
const crlf = (s: string) => s.replaceAll('\n', '\r\n');
const dir = mkdtempSync(join(tmpdir(), 'cal-'));
const uri = (name: string) => pathToFileURL(join(dir, name)).href;
const [up, down] = [new PassThrough(), new PassThrough()];
serve(
  createConnection(new StreamMessageReader(up), new StreamMessageWriter(down)),
  resolve('packages/server/src/worker.ts'),
  resolve('packages/server/src/seeker.ts'),
);
const editor = createProtocolConnection(new StreamMessageReader(down), new StreamMessageWriter(up));
editor.listen();
type Place = {
  uri: string;
  range: { start: { line: number; character: number }; end: { line: number; character: number } };
};
const page = uri('page.txt');
const rows = PAGE.split('\n');
/** The cursor on `word` in the first line that holds `row`; `nth` counts the word in that line. */
const at = (row: string, word: string, nth = 0) => {
  const line = rows.findIndex((r) => r.includes(row));
  let character = -1;
  for (let i = 0; i <= nth; i++) {
    character = rows[line].indexOf(word, character + 1);
  }
  if (line < 0 || character < 0) {
    throw new Error(`no ${word} in ${row}`);
  }
  return { textDocument: { uri: page }, position: { line, character: character + 1 } };
};
const hover = async (row: string, word: string, nth?: number) =>
  (await editor.sendRequest<{ contents: { value: string } } | null>('textDocument/hover', at(row, word, nth)))?.contents
    .value ?? '';
const go = async (row: string, word: string, nth?: number) => {
  const texts: Record<string, string> = {
    [uri('tables.txt')]: BOAT + HARBOUR,
    [page]: PAGE,
    [uri('second.txt')]: BOAT,
  };
  return ((await editor.sendRequest<Place[] | null>('textDocument/definition', at(row, word, nth))) ?? []).map(
    (l) =>
      `${l.uri.slice(l.uri.lastIndexOf('/') + 1)} ${texts[l.uri].split('\n')[l.range.start.line].slice(l.range.start.character, l.range.end.character)}`,
  );
};
beforeAll(async () => {
  writeFileSync(join(dir, 'tables.txt'), crlf(BOAT + HARBOUR));
  writeFileSync(join(dir, 'page.txt'), crlf(PAGE));
  await editor.sendRequest('initialize', {
    processId: null,
    rootUri: null,
    capabilities: {},
    workspaceFolders: [{ uri: pathToFileURL(dir).href, name: 'x' }],
  });
  await editor.sendNotification('initialized', {});
  await editor.sendNotification('textDocument/didOpen', {
    textDocument: { uri: page, languageId: 'cal', version: 1, text: crlf(PAGE) },
  });
  // On a busy computer reading takes longer than an answer waits; what is said then is no part of these tests.
  for (let state = ''; state !== 'ready'; await new Promise((next) => setTimeout(next, 20))) {
    ({
      index: { state },
    } = await editor.sendRequest<{ index: { state: string } }>('cal/state', {}));
  }
});
afterAll(() => {
  editor.dispose();
  rmSync(dir, { recursive: true, force: true });
});

test('B1: a type names its table: on the word and on the number', async () => {
  for (const word of ['Record', '50000']) {
    expect(await hover('Boat@3', word)).toContain('Table 50000 Boat');
    expect(await go('Boat@3', word)).toEqual(['tables.txt Boat']);
  }
  expect(await hover('Boat@3', 'Boat')).toContain('Table 50000 **Boat**');
});
test('B2: the same field with and without its record, and in an expression of a control', async () => {
  for (const [row, word, nth] of [
    ['Code := Rec.Code', 'Code', 1],
    ['SourceExpr=Code', 'Code', 0],
  ] as const) {
    expect(await go(row, word, nth)).toEqual(['tables.txt Code']);
    expect(await hover(row, word, nth)).toContain('Field 2 of table 50000 **Boat**');
  }
});
test('B3: a global of the same name is named, and that the order is not proven (OQ-14)', async () => {
  expect(await hover('Code := Rec.Code', 'Code')).toMatch(/There is also the global variable `Code`\..* not proven/);
  expect(await hover('ERROR(Text001,Name)', 'Name')).toContain('Hides the global variable `Name`.');
});
test('RES-002: that a function of ours comes before the platform is proven, and hover says so', async () => {
  const text = await hover('Evaluate(1)', 'Evaluate');
  expect(text).toContain('Hides the platform function `EVALUATE`.');
  expect(text).not.toContain('not proven');
});
test('B4, DCL-003: a field and a parameter in one call; a copy and a reference', async () => {
  expect(await hover('Boat.SETRANGE', 'No.')).toContain('Field 1 of table 50000');
  expect(await hover('Boat.SETRANGE', 'Name')).toContain('Parameter by value: a copy');
  expect(await go('Boat.SETRANGE', 'Name')).toEqual(['page.txt Name']);
  expect(await hover('Sink@1', 'Other')).toMatch(
    /VAR Other : TEMPORARY Record 50000[\s\S]*by reference[\s\S]*only in memory/,
  );
});
test('B5: formulas and relations in words', async () => {
  const relation = await hover('Boat."Harbour Code"', 'Harbour');
  expect(relation).toContain('- Harbour, where Open is Yes — if Kind is Motor');
  expect(relation).toContain('- No\\. in Ghost — otherwise'.replace('\\.', '.'));
  const formula = await hover('Boat.Trips', 'Trips');
  expect(formula).toContain("Number of records in Trip, where Boat No. = this record's No.");
  expect(formula).toContain('empty in code until `CALCFIELDS`');
});
test('B6, F-HOV-7: what is not here is said to be not here, without a jump', async () => {
  expect(await hover('Ghost@4', '50099')).toContain(
    'Table 50099 is not in this workspace. It may exist in the database.',
  );
  expect(await hover('Ghost.Sail', 'Sail')).toContain('Table 50099 is not in this workspace');
  expect(await go('Ghost.Sail', 'Sail')).toEqual([]);
  expect(await hover('Boat.Nothing', 'Nothing')).toContain(
    '`Nothing` is not known here: the table has no field or function of this name.',
  );
});
test('F-WSP-8: in a workspace that is declared complete, a missing object does not exist', async () => {
  const set = (completeWorkspace: boolean) =>
    editor.sendNotification('workspace/didChangeConfiguration', { settings: { cal: { completeWorkspace } } });
  await set(true);
  expect(await hover('Ghost@4', '50099')).toContain('Table 50099 does not exist in this workspace.');
  await set(false);
});
test('B7: an option member and a table of one name; the member behind a number', async () => {
  expect(await hover('Kind::Harbour', 'Harbour')).toMatch(/Harbour = 2[\s\S]*\*\*2 Harbour\*\*/);
  expect(await hover('DATABASE::Harbour', 'Harbour')).toContain('Table 50001 Harbour');
  expect(await hover('Boat.Kind = 1', '1')).toContain('Motor = 1');
});
test('B8: a text constant in all languages with its note', async () => {
  const text = await hover('ERROR(Text001', 'Text001');
  expect(text).toMatch(/`DEU` %1 ist gesunken\.\s+`ENU` %1 has sunk\./);
  expect(text).toContain('Note for translators: %1 = the boat');
});
test('B9: a platform function: signature, our words, what ignoring the result does, link', async () => {
  const text = await hover('Boat.GET', 'GET');
  expect(text).toContain('Record.GET(');
  expect(text).toContain('Gets the record with these primary key values.');
  expect(text).toContain('a failure stops the code');
  expect(text).toMatch(/\(https:\/\/learn\.microsoft\.com\/.*get-function--record-\)/);
  expect(await hover('ERROR(Text001', 'ERROR')).not.toContain('a failure stops');
});
test('F-HOV-1, F-HOV-5: a function of another object, and the object behind a number', async () => {
  expect(await hover('Boat.Repaint', 'Repaint')).toContain(
    'PROCEDURE Repaint(VAR Colour : Code[10]; Times : Integer) : Boolean',
  );
  expect(await go('Boat.Repaint', 'Repaint')).toEqual(['tables.txt Repaint']);
  expect(await hover('PAGE.RUN(50010)', '50010')).toContain('Page 50010 Boat Card');
  expect(await go('PAGE.RUN(50010)', '50010')).toEqual(['page.txt Boat Card']);
});
test('OBJ-080: the same object in two files: both are offered', async () => {
  const other = { uri: uri('second.txt'), languageId: 'cal', version: 1, text: crlf(BOAT) };
  await editor.sendNotification('textDocument/didOpen', { textDocument: other });
  expect((await go('Boat.Repaint', 'Repaint')).sort()).toEqual(['second.txt Repaint', 'tables.txt Repaint']);
  await editor.sendNotification('textDocument/didClose', { textDocument: { uri: other.uri } });
  expect(await go('Boat.Repaint', 'Repaint')).toEqual(['tables.txt Repaint']);
});
test('unsaved text wins over the file: a field that was only typed is found', async () => {
  const text = crlf(HARBOUR).replace('Open  ', 'Shut  ');
  await editor.sendNotification('textDocument/didOpen', {
    textDocument: {
      uri: uri('new.txt'),
      languageId: 'cal',
      version: 1,
      text: text.replace('50001 Harbour', '50099 Ghost').replace('Code  ', 'Sail  '),
    },
  });
  expect(await hover('Ghost.Sail', 'Sail')).toContain('Field 1 of table 50099');
  await editor.sendNotification('textDocument/didClose', { textDocument: { uri: uri('new.txt') } });
});
test('B10: objects, fields and functions by number and by name', async () => {
  const find = async (query: string) =>
    (await editor.sendRequest<{ name: string; containerName?: string }[]>('workspace/symbol', { query })).map((s) =>
      s.containerName ? `${s.name} in ${s.containerName}` : s.name,
    );
  expect((await find('t50001'))[0]).toBe('Table 50001 Harbour');
  expect((await find('pag 50010'))[0]).toBe('Page 50010 Boat Card');
  expect((await find('50000'))[0]).toBe('Table 50000 Boat');
  expect((await find('boat')).slice(0, 2)).toEqual(['Table 50000 Boat', 'Page 50010 Boat Card']);
  expect(await find('repai')).toEqual(['Repaint in Table 50000 Boat']);
  expect(await find('harbour code')).toEqual(['Harbour Code in Table 50000 Boat']);
  expect(await find('c50000')).toEqual([]);
  const { objects } = await editor.sendRequest<{ objects: { title: string; location: Place }[] }>('cal/objects', {
    query: 'page boat',
  });
  expect(objects.map((o) => o.title)).toEqual(['Page 50010 Boat Card']);
  expect(objects[0].location.range.start).toEqual({ line: 0, character: 18 });
});
