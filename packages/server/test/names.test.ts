// Hover, definition and search through the protocol, on a folder of files (specs/002-meaning.md, B1 to B10).
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { Hover, Location, MarkupContent } from 'vscode-languageserver/node';
import {
  connectEditor,
  fileNameOf,
  initialize,
  makeTemporaryFolder,
  openDocument,
  positionOf,
  waitUntilRead,
  withCrLf,
} from './editor.ts';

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
const folder = makeTemporaryFolder();
const uri = (name: string) => pathToFileURL(join(folder, name)).href;
const editor = connectEditor();
editor.listen();
const page = uri('page.txt');
const pageLines = PAGE.split('\n');

/** The parameters of a question with the cursor inside `word`; `nth` counts the word in its line. */
const inWord = (lineText: string, word: string, nth?: number) => {
  const { line, character } = positionOf(pageLines, lineText, word, nth);
  return { textDocument: { uri: page }, position: { line, character: character + 1 } };
};
const hoverOf = async (lineText: string, word: string, nth?: number) => {
  const hover = await editor.sendRequest<Hover | null>('textDocument/hover', inWord(lineText, word, nth));
  return (hover?.contents as MarkupContent | undefined)?.value ?? '';
};

/** Where the definition stands, as the name of the file and the text that is marked there. */
const definitionsOf = async (lineText: string, word: string, nth?: number) => {
  const texts: Record<string, string> = {
    [uri('tables.txt')]: BOAT + HARBOUR,
    [page]: PAGE,
    [uri('second.txt')]: BOAT,
  };
  const locations = await editor.sendRequest<Location[] | null>('textDocument/definition', inWord(lineText, word, nth));
  return (locations ?? []).map(({ uri: target, range: { start, end } }) => {
    const line = texts[target].split('\n')[start.line];
    return `${fileNameOf(target)} ${line.slice(start.character, end.character)}`;
  });
};

beforeAll(async () => {
  writeFileSync(join(folder, 'tables.txt'), withCrLf(BOAT + HARBOUR));
  writeFileSync(join(folder, 'page.txt'), withCrLf(PAGE));
  await initialize(editor, [folder]);
  await editor.sendNotification('initialized', {});
  await openDocument(editor, page, withCrLf(PAGE));
  await waitUntilRead(editor);
});
afterAll(() => {
  editor.dispose();
  rmSync(folder, { recursive: true, force: true });
});

test('B1: a type names its table: on the word and on the number', async () => {
  for (const word of ['Record', '50000']) {
    expect(await hoverOf('Boat@3', word)).toContain('Table 50000 Boat');
    expect(await definitionsOf('Boat@3', word)).toEqual(['tables.txt Boat']);
  }
  expect(await hoverOf('Boat@3', 'Boat')).toContain('Table 50000 **Boat**');
});

test('F-NAV-1: every column of a type with its number leads to the table, the space too', async () => {
  const { line, character } = positionOf(pageLines, 'Boat@3', 'Record');
  for (let column = 0; column <= 'Record 50000'.length; column++) {
    const position = { line, character: character + column };
    const asked = { textDocument: { uri: page }, position };
    const found = await editor.sendRequest<Location[] | null>('textDocument/definition', asked);
    expect(
      found?.map((location) => fileNameOf(location.uri)),
      `column ${column}`,
    ).toEqual(['tables.txt']);
  }
});

test('B2: the same field with and without its record, and in an expression of a control', async () => {
  for (const [lineText, word, nth] of [
    ['Code := Rec.Code', 'Code', 1],
    ['SourceExpr=Code', 'Code', 0],
  ] as const) {
    expect(await definitionsOf(lineText, word, nth)).toEqual(['tables.txt Code']);
    expect(await hoverOf(lineText, word, nth)).toContain('Field 2 of table 50000 **Boat**');
  }
});

test('B3: a global of the same name is named, and that the order is not proven (OQ-14)', async () => {
  expect(await hoverOf('Code := Rec.Code', 'Code')).toMatch(/There is also the global variable `Code`\..* not proven/);
  expect(await hoverOf('ERROR(Text001,Name)', 'Name')).toContain('Hides the global variable `Name`.');
});

test('RES-002: that a function of ours comes before the platform is proven, and hover says so', async () => {
  const text = await hoverOf('Evaluate(1)', 'Evaluate');
  expect(text).toContain('Hides the platform function `EVALUATE`.');
  expect(text).not.toContain('not proven');
});

test('B4, DCL-003: a field and a parameter in one call; a copy and a reference', async () => {
  expect(await hoverOf('Boat.SETRANGE', 'No.')).toContain('Field 1 of table 50000');
  expect(await hoverOf('Boat.SETRANGE', 'Name')).toContain('Parameter by value: a copy');
  expect(await definitionsOf('Boat.SETRANGE', 'Name')).toEqual(['page.txt Name']);
  expect(await hoverOf('Sink@1', 'Other')).toMatch(
    /VAR Other : TEMPORARY Record 50000[\s\S]*by reference[\s\S]*only in memory/,
  );
});

test('B5: formulas and relations in words', async () => {
  const relation = await hoverOf('Boat."Harbour Code"', 'Harbour');
  expect(relation).toContain('- Harbour, where Open is Yes — if Kind is Motor');
  expect(relation).toContain('- No\\. in Ghost — otherwise'.replace('\\.', '.'));
  const formula = await hoverOf('Boat.Trips', 'Trips');
  expect(formula).toContain("Number of records in Trip, where Boat No. = this record's No.");
  expect(formula).toContain('empty in code until `CALCFIELDS`');
});

test('B6, F-HOV-7: what is not here is said to be not here, without a jump', async () => {
  expect(await hoverOf('Ghost@4', '50099')).toContain(
    'Table 50099 is not in this workspace. It may exist in the database.',
  );
  expect(await hoverOf('Ghost.Sail', 'Sail')).toContain('Table 50099 is not in this workspace');
  expect(await definitionsOf('Ghost.Sail', 'Sail')).toEqual([]);
  expect(await hoverOf('Boat.Nothing', 'Nothing')).toContain(
    '`Nothing` is not known here: the table has no field or function of this name.',
  );
});

test('F-WSP-8: in a workspace that is declared complete, a missing object does not exist', async () => {
  const declareComplete = (completeWorkspace: boolean) =>
    editor.sendNotification('workspace/didChangeConfiguration', { settings: { cal: { completeWorkspace } } });
  await declareComplete(true);
  expect(await hoverOf('Ghost@4', '50099')).toContain('Table 50099 does not exist in this workspace.');
  await declareComplete(false);
});

test('B7: an option member and a table of one name; the member behind a number', async () => {
  expect(await hoverOf('Kind::Harbour', 'Harbour')).toMatch(/Harbour = 2[\s\S]*\*\*2 Harbour\*\*/);
  expect(await hoverOf('DATABASE::Harbour', 'Harbour')).toContain('Table 50001 Harbour');
  expect(await hoverOf('Boat.Kind = 1', '1')).toContain('Motor = 1');
});

test('B8: a text constant in all languages with its note', async () => {
  const text = await hoverOf('ERROR(Text001', 'Text001');
  expect(text).toMatch(/`DEU` %1 ist gesunken\.\s+`ENU` %1 has sunk\./);
  expect(text).toContain('Note for translators: %1 = the boat');
});

test('B9: a platform function: signature, our words, what ignoring the result does, link', async () => {
  const text = await hoverOf('Boat.GET', 'GET');
  expect(text).toContain('Record.GET(');
  expect(text).toContain('Gets the record with these primary key values.');
  expect(text).toContain('a failure stops the code');
  expect(text).toMatch(/\(https:\/\/learn\.microsoft\.com\/.*get-function--record-\)/);
  expect(await hoverOf('ERROR(Text001', 'ERROR')).not.toContain('a failure stops');
});

test('F-HOV-1, F-HOV-5: a function of another object, and the object behind a number', async () => {
  expect(await hoverOf('Boat.Repaint', 'Repaint')).toContain(
    'PROCEDURE Repaint(VAR Colour : Code[10]; Times : Integer) : Boolean',
  );
  expect(await definitionsOf('Boat.Repaint', 'Repaint')).toEqual(['tables.txt Repaint']);
  expect(await hoverOf('PAGE.RUN(50010)', '50010')).toContain('Page 50010 Boat Card');
  expect(await definitionsOf('PAGE.RUN(50010)', '50010')).toEqual(['page.txt Boat Card']);
});

test('OBJ-080: the same object in two files: both are offered', async () => {
  const second = uri('second.txt');
  await openDocument(editor, second, withCrLf(BOAT));
  expect((await definitionsOf('Boat.Repaint', 'Repaint')).sort()).toEqual(['second.txt Repaint', 'tables.txt Repaint']);
  await editor.sendNotification('textDocument/didClose', { textDocument: { uri: second } });
  expect(await definitionsOf('Boat.Repaint', 'Repaint')).toEqual(['tables.txt Repaint']);
});

test('unsaved text wins over the file: a field that was only typed is found', async () => {
  const ghost = withCrLf(HARBOUR)
    .replace('Open  ', 'Shut  ')
    .replace('50001 Harbour', '50099 Ghost')
    .replace('Code  ', 'Sail  ');
  await openDocument(editor, uri('new.txt'), ghost);
  expect(await hoverOf('Ghost.Sail', 'Sail')).toContain('Field 1 of table 50099');
  await editor.sendNotification('textDocument/didClose', { textDocument: { uri: uri('new.txt') } });
});

test('B10: objects, fields and functions by number and by name', async () => {
  const find = async (query: string) =>
    (await editor.sendRequest<{ name: string; containerName?: string }[]>('workspace/symbol', { query })).map(
      ({ name, containerName }) => (containerName ? `${name} in ${containerName}` : name),
    );
  expect((await find('t50001'))[0]).toBe('Table 50001 Harbour');
  expect((await find('pag 50010'))[0]).toBe('Page 50010 Boat Card');
  expect((await find('50000'))[0]).toBe('Table 50000 Boat');
  expect((await find('boat')).slice(0, 2)).toEqual(['Table 50000 Boat', 'Page 50010 Boat Card']);
  expect(await find('repai')).toEqual(['Repaint in Table 50000 Boat']);
  expect(await find('harbour code')).toEqual(['Harbour Code in Table 50000 Boat']);
  expect(await find('c50000')).toEqual([]);
  const { objects } = await editor.sendRequest<{ objects: { title: string; location: Location }[] }>('cal/objects', {
    query: 'page boat',
  });
  expect(objects.map(({ title }) => title)).toEqual(['Page 50010 Boat Card']);
  expect(objects[0].location.range.start).toEqual({ line: 0, character: 18 });
});

test('OBJ-082: the length of a text is no number of an object', async () => {
  const lines = [
    'OBJECT Table 50090 Lengths',
    '{',
    '  FIELDS',
    '  {',
    '    { 1   ;   ;Short               ;Code20         }',
    '    { 2   ;   ;Long                ;Text250        }',
    '  }',
    '  CODE',
    '  {',
    '    VAR',
    '      Word@1 : Code[20];',
    '',
    '    BEGIN',
    '    END.',
    '  }',
    '}',
  ];
  const lengths = uri('lengths.cal');
  await openDocument(editor, lengths, withCrLf(lines.join('\n')));
  for (const [lineText, type] of [
    ['Short', 'Code20'],
    ['Long', 'Text250'],
    ['Word@1', 'Code[20]'],
  ]) {
    const line = lines.findIndex((text) => text.includes(lineText));
    const start = lines[line].indexOf(type);
    for (let column = 0; column <= type.length; column++) {
      const asked = { textDocument: { uri: lengths }, position: { line, character: start + column } };
      const hover = await editor.sendRequest<Hover | null>('textDocument/hover', asked);
      const text = (hover?.contents as MarkupContent | undefined)?.value ?? '';
      expect(text, `${type}, column ${column}`).not.toMatch(/\b(?:Table|Codeunit) (?:20|250)\b|workspace/i);
      expect(await editor.sendRequest('textDocument/definition', asked), `${type}, column ${column}`).toBeNull();
    }
  }
});
