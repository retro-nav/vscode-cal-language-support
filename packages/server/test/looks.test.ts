// Colours, hints and occurrences through the protocol (specs/002-meaning.md: B1, B6, B8, B15; F-HL-2, F-INL-1, F-INL-4, F-NAV-5).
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

const TABLE = `OBJECT Table 50000 Boat Of Mine
{
  FIELDS
  {
    { 1   ;   ;No.                 ;Code10         }
    { 2   ;   ;Kind                ;Option        ;OptionString=[ ,Motor,Sail] }
    { 3   ;   ;Old Name            ;Text30        ;ObsoleteState=Pending }
    { 4   ;   ;Clash               ;Text30         }
  }
  CODE
  {
    BEGIN
    END.
  }
}
`;
const UNIT = `OBJECT Codeunit 50001 Yard
{
  PROPERTIES
  {
    TableNo=50000;
    Permissions=TableData 50000=r,
                TableData 50099=r;
  }
  CODE
  {
    VAR
      Boat@1 : TEMPORARY Record 50000;
      Text001@2 : TextConst '@@@="%1 = boat";DEU=%1 ist weg.;ENU=%1 is gone.';
      Total@3 : Integer;

    PROCEDURE Count@1(Boat@1000 : Record 50000;"My Step"@1001 : Integer) : Integer;
    VAR
      i@1002 : Integer;
      Ghost@1003 : Record 50099;
    BEGIN
      FOR i := 1 TO 10 DO BEGIN
        IF i = 5 THEN
          BREAK
        ELSE
          Total += "My Step";
        WHILE TRUE DO
          BREAK;
      END;
      CASE Boat.Kind OF
        Boat.Kind::Motor: EXIT(1);
        ELSE EXIT(2);
      END;
      Ghost.Sail(Total);
      ERROR(Text001,Boat."Old Name");
    END;

    PROCEDURE Reset@2();
    BEGIN
      Boat."No." := 'x';
      Total := 0;
      Boat.INSERT;
    END;

    LOCAL PROCEDURE Paint@3(Colour@1000 : Code[10];Coats@1001 : Integer;Dry@1002 : Boolean;"Hull Form"@1003 : Option);
    VAR
      Real@1004 : Record 50000;
      Clash@1007 : Text;
      Ghost@1008 : Record 50099;
      Ship@1005 : TEMPORARY Record 50000;
      Sum@1006 : Decimal;
    BEGIN
      Paint('RED',-2,TRUE,Ship.Kind::Sail);
      Paint(Colour,Coats,NOT Dry,Ship.Kind);
      Paint(FORMAT(5),Sum,Dry,Real.Kind);
      Paint('A',
        3,FALSE,1);
      Ship.INSERT(TRUE);
      Real.DELETE(FALSE);
      Sum := ROUND(Sum,0.01);
      Colour := COPYSTR('x',1,2);
      MESSAGE('a',1,2);
      WITH Ship DO BEGIN
        "Old Name" := Colour;
        MODIFY;
        WITH Real DO
          "No." := 'y';
      END;
      IF Ship.Kind = 1 THEN;
      WITH Ghost DO Foo := 1;
      WITH Ship DO WITH Ghost DO Kind := Kind::Sail;
      WITH Ghost DO Paint('B',4,TRUE,2);
      WITH Ship DO Clash := '';
    END;

    BEGIN
    END.
  }
}
`;
const crlf = (s: string) => s.replaceAll('\n', '\r\n');
const rows = UNIT.split('\n');
const dir = mkdtempSync(join(tmpdir(), 'cal-'));
const uri = pathToFileURL(join(dir, 'unit.cal')).href;
const textDocument = { uri };
const [up, down] = [new PassThrough(), new PassThrough()];
serve(
  createConnection(new StreamMessageReader(up), new StreamMessageWriter(down)),
  resolve('packages/server/src/worker.ts'),
  resolve('packages/server/src/seeker.ts'),
);
const editor = createProtocolConnection(new StreamMessageReader(down), new StreamMessageWriter(up));
let refreshed = 0;
let legend: { tokenTypes: string[]; tokenModifiers: string[] };
editor.onRequest('workspace/semanticTokens/refresh', () => {
  refreshed++;
  return null;
});
editor.onRequest('workspace/inlayHint/refresh', () => null);
editor.listen();
const lineOf = (row: string) => {
  const i = rows.findIndex((r) => r.includes(row));
  if (i < 0) {
    throw new Error(`no ${row}`);
  }
  return i;
};
const all = { start: { line: 0, character: 0 }, end: { line: rows.length, character: 0 } };

/** `parameter Boat`, `property+modification No.`: the colours of one line. */
async function colours(row: string, range: object = all) {
  const { data } = await editor.sendRequest<{ data: number[] }>('textDocument/semanticTokens/range', {
    textDocument,
    range,
  });
  const found: string[] = [];
  let line = 0;
  let column = 0;
  for (let i = 0; i < data.length; i += 5) {
    const [down, right, length, type, bits] = data.slice(i, i + 5);
    line += down;
    column = down ? right : column + right;
    if (line === lineOf(row)) {
      found.push(
        `${[legend.tokenTypes[type], ...legend.tokenModifiers.filter((_, n) => bits & (1 << n))].join('+')} ${rows[line].slice(column, column + length)}`,
      );
    }
  }
  return found;
}
type Label = string | { value: string; location?: { uri: string } }[];
/** The line with its hints in ‹›. */
async function hinted(row: string) {
  const line = lineOf(row);
  const hints = await editor.sendRequest<{ position: { line: number; character: number }; label: Label }[]>(
    'textDocument/inlayHint',
    { textDocument, range: { start: { line, character: 0 }, end: { line: line + 1, character: 0 } } },
  );
  let text = rows[line];
  for (const { position: p, label } of hints.filter((h) => h.position.line === line).reverse()) {
    text = `${text.slice(0, p.character)}‹${typeof label === 'string' ? label : label[0].value}›${text.slice(p.character)}`;
  }
  return text.trim();
}
/** `22 BEGIN`: what is marked with the cursor on `word`, by line, with `=` for a write and `:` for where it is given. */
async function marked(row: string, word: string, nth = 0) {
  const line = lineOf(row);
  let character = -1;
  for (let i = 0; i <= nth; i++) {
    character = rows[line].indexOf(word, character + 1);
  }
  const found = await editor.sendRequest<{ range: typeof all; kind: number }[] | null>(
    'textDocument/documentHighlight',
    { textDocument, position: { line, character } },
  );
  return found
    ?.sort((a, b) => a.range.start.line - b.range.start.line || a.range.start.character - b.range.start.character)
    .map(
      ({ range: { start, end }, kind }) =>
        `${start.line + 1 - line - 1} ${rows[start.line].slice(start.character, end.character)}${kind === 3 ? '=' : kind === 1 ? ':' : ''}`,
    );
}
beforeAll(async () => {
  writeFileSync(join(dir, 'table.txt'), crlf(TABLE));
  const { capabilities } = await editor.sendRequest<{
    capabilities: { semanticTokensProvider: { legend: typeof legend } };
  }>('initialize', {
    processId: null,
    rootUri: null,
    workspaceFolders: [{ uri: pathToFileURL(dir).href, name: 'x' }],
    capabilities: { workspace: { semanticTokens: { refreshSupport: true }, inlayHint: { refreshSupport: true } } },
  });
  legend = capabilities.semanticTokensProvider.legend;
  await editor.sendNotification('textDocument/didOpen', {
    textDocument: { uri, languageId: 'cal', version: 1, text: crlf(UNIT) },
  });
  await editor.sendNotification('initialized', {});
});
afterAll(() => {
  editor.dispose();
  rmSync(dir, { recursive: true, force: true });
});

test('Q-PER-5: colours are asked for again when the index is ready', async () => {
  await expect.poll(() => refreshed, { timeout: 30_000 }).toBeGreaterThan(0);
});
test('F-HL-2: parameters, globals, locals, fields and platform functions differ; what is written is marked', async () => {
  expect(await colours('PROCEDURE Count@1')).toEqual([
    'function+declaration Count',
    'parameter+declaration Boat',
    'parameter+declaration "My Step"',
  ]);
  expect(await colours('Total += "My Step"')).toEqual(['variable+modification+global Total', 'parameter "My Step"']);
  expect(await colours('FOR i := 1')).toEqual(['variable+modification i']);
  expect(await colours(`Boat."No." := 'x'`)).toEqual(['variable+global+temporary Boat', 'property+modification "No."']);
  expect(await colours('Boat.INSERT')).toEqual(['variable+global+temporary Boat', 'function+defaultLibrary INSERT']);
  expect(await colours('Kind::Motor: EXIT')).toEqual(['parameter Boat', 'property Kind', 'enumMember Motor']);
});
test('OBJ-014, F-HL-2: an obsolete field is deprecated; a text constant is read only', async () => {
  expect(await colours('ERROR(Text001')).toEqual([
    'function+defaultLibrary ERROR',
    'variable+readonly+global Text001',
    'parameter Boat',
    'property+deprecated "Old Name"',
  ]);
});
test('B6: what is not known keeps the colour of the grammar', async () => {
  expect(await colours('Ghost.Sail')).toEqual(['variable Ghost', 'variable+global Total']);
});
test('F-WSP-12: names from objects outside the number ranges; one of our fields in a table of others is ours', async () => {
  const choose = (numberRanges: unknown) =>
    editor.sendNotification('workspace/didChangeConfiguration', { settings: { cal: { numberRanges } } });
  await choose(['50001..50099', '4']);
  expect(await colours(`Boat."No." := 'x'`)).toEqual([
    'variable+global+temporary Boat',
    'property+modification+outside "No."',
  ]);
  expect(await colours("WITH Ship DO Clash := ''")).toEqual(['variable+temporary Ship', 'property+modification Clash']);
  expect(await colours("Paint('RED'")).toEqual([
    'function Paint',
    'variable+temporary Ship',
    'property+outside Kind',
    'enumMember Sail',
  ]);
  expect(await colours('PROCEDURE Count@1')).toEqual([
    'function+declaration Count',
    'parameter+declaration Boat',
    'parameter+declaration "My Step"',
  ]);
  for (const none of [[], undefined, 'x', ['a..b', 7]]) {
    await choose(none);
    expect(await colours('Boat."No."')).toEqual(['variable+global+temporary Boat', 'property+modification "No."']);
  }
});
test('F-HL-2: only the part that was asked for', async () => {
  const line = lineOf('Total := 0');
  const range = { start: { line, character: 0 }, end: { line, character: 20 } };
  expect(await colours('Total := 0', range)).toEqual(['variable+modification+global Total']);
  expect(await colours('Total += "My Step"', range)).toEqual([]);
});
test('B1, F-INL-1: the name behind every number of an object, also in a list of permissions', async () => {
  expect(await hinted('Ghost@1003')).toBe('Ghost@1003 : Record 50099;');
  expect(await hinted('PROCEDURE Count')).toBe(
    'PROCEDURE Count@1(Boat@1000 : Record 50000‹Boat Of Mine›;"My Step"@1001 : Integer) : Integer;',
  );
  expect(await hinted('TableNo=')).toBe('TableNo=50000‹Boat Of Mine›;');
  expect(await hinted('Permissions=')).toBe('Permissions=TableData 50000‹Boat Of Mine›=r,');
  expect(await hinted('OBJECT Codeunit')).toBe('OBJECT Codeunit 50001 Yard');
});
test('B8, F-INL-4: what a text constant says, where it is used', async () => {
  expect(await hinted('ERROR(Text001')).toBe('ERROR(Text001‹%1 is gone.›,Boat."Old Name");');
  expect(await hinted('Text001@2')).not.toContain('‹');
});
test('B15: each hint has its own setting, and only that one disappears', async () => {
  const set = (hints: object) =>
    editor.sendNotification('workspace/didChangeConfiguration', { settings: { cal: { hints } } });
  await set({ objectNames: false });
  expect(await hinted('TableNo=')).toBe('TableNo=50000;');
  expect(await hinted('ERROR(Text001')).toContain('‹%1 is gone.›');
  await set({ textConstants: false });
  expect(await hinted('TableNo=')).toContain('‹Boat Of Mine›');
  expect(await hinted('ERROR(Text001')).not.toContain('‹');
  await set({});
});
test('F-NAV-5: occurrences are those of the same thing, with writes', async () => {
  expect(await marked('Total += ', 'Total')).toEqual(['-11 Total:', '0 Total=', '8 Total', '15 Total=']);
  // The parameter and the global of one name are two things (DCL-001).
  expect(await marked('CASE Boat.Kind', 'Boat')).toEqual(['-13 Boat:', '0 Boat', '1 Boat', '5 Boat']);
  expect(await marked('Boat.INSERT', 'Boat')).toEqual(['-29 Boat:', '-2 Boat', '0 Boat']);
  expect((await marked('TableNo=', '50000'))!.map((m) => m.replace(/^\S+ /, ''))).toEqual([
    '50000',
    '50000',
    'Record 50000',
    'Record 50000',
    'Record 50000',
    'Record 50000',
  ]);
});
test('F-NAV-5: a name that is not known marks nothing, and never the words that look alike', async () => {
  expect(await marked('Ghost.Sail', 'Sail')).toEqual([]);
});
test('F-NAV-5, STM-040, STM-041: words that belong together', async () => {
  expect(await marked('IF i = 5', 'IF')).toEqual(['0 IF', '0 THEN', '2 ELSE'].map((s) => `${s}:`));
  expect(await marked('FOR i', 'FOR')).toEqual(['0 FOR', '0 TO', '0 DO', '2 BREAK'].map((s) => `${s}:`));
  expect(await marked('FOR i', 'BEGIN')).toEqual(['0 BEGIN:', '7 END:']);
  expect(await marked('WHILE TRUE', 'WHILE')).toEqual(['0 WHILE:', '0 DO:', '1 BREAK:']);
  expect(await marked('CASE Boat.Kind', 'CASE')).toEqual(['0 CASE:', '0 OF:', '2 ELSE:', '3 END:']);
  expect(await marked('ELSE EXIT', 'ELSE')).toEqual(['-2 CASE:', '-2 OF:', '0 ELSE:', '1 END:']);
  expect(await marked('ELSE EXIT', 'EXIT')).toEqual(['-15 PROCEDURE:', '-1 EXIT:', '0 EXIT:']);
});

const choose = (hints: object) =>
  editor.sendNotification('workspace/didChangeConfiguration', {
    settings: { cal: { hints: { objectNames: false, textConstants: false, ...hints } } },
  });
test('Q-USE-1: only names of objects and text constants are shown unless somebody asks for more', async () => {
  await editor.sendNotification('workspace/didChangeConfiguration', { settings: {} });
  for (const row of ["Paint('RED'", 'Ship.INSERT(TRUE)', '"Old Name" := Colour']) {
    expect(await hinted(row)).not.toContain('‹');
  }
});
test('C11, F-INL-2: names of parameters before literals, not before what says them already', async () => {
  await choose({ parameterNames: 'literals' });
  expect(await hinted("Paint('RED'")).toBe("Paint(‹Colour:›'RED',‹Coats:›-2,‹Dry:›TRUE,Ship.Kind::Sail);");
  expect(await hinted('Paint(Colour,')).not.toContain('‹');
  expect(await hinted('3,FALSE,1)')).toBe('‹Coats:›3,‹Dry:›FALSE,‹Hull Form:›1);'); // the call begins on the line above
  expect(await hinted('Ship.INSERT(TRUE)')).toBe('Ship.INSERT(‹RunTrigger:›TRUE);');
  expect(await hinted('ROUND(Sum')).toBe('Sum := ROUND(Sum,‹Precision:›0.01);');
  expect(await hinted('COPYSTR(')).toBe("Colour := COPYSTR('x',‹Position:›1,‹Length:›2);");
  expect(await hinted("MESSAGE('a'")).not.toContain('‹');
  await choose({ parameterNames: 'all' });
  expect(await hinted('Paint(Colour,')).toBe('Paint(Colour,Coats,NOT Dry,‹Hull Form:›Ship.Kind);');
  expect(await hinted('Paint(FORMAT')).toBe('Paint(‹Colour:›FORMAT(5),‹Coats:›Sum,Dry,‹Hull Form:›Real.Kind);');
});
test('F-INL-3, PRP-054: the number of an option, counted from the blank one', async () => {
  await choose({ optionNumbers: true });
  expect(await hinted("Paint('RED'")).toBe("Paint('RED',-2,TRUE,Ship.Kind::Sail‹2›);");
  expect(await hinted('Boat.Kind::Motor')).toContain('Motor‹1›:');
  expect(await hinted('IF Ship.Kind = 1')).not.toContain('‹');
});
test('F-INL-5, STM-030: the record behind a name in WITH, the inner one first', async () => {
  await choose({ withRecords: true });
  expect(await hinted('"Old Name" := Colour')).toBe('"Old Name"‹Ship› := Colour;');
  expect(await hinted('"No." := \'y\'')).toBe('"No."‹Real› := \'y\';');
  expect(await hinted('Ship.INSERT(TRUE)')).not.toContain('‹');
});
test('F-INL-6: a change that stays in memory, with and without the record before it', async () => {
  await choose({ temporaryRecords: true });
  expect(await hinted('Ship.INSERT(TRUE)')).toBe('Ship.INSERT‹temporary›(TRUE);');
  expect(await hinted('        MODIFY;')).toBe('MODIFY‹temporary›;');
  expect(await hinted('Real.DELETE')).not.toContain('‹');
});
test('RES-004, OQ-14: no hint where hover would say that it is not certain', async () => {
  await choose({ withRecords: true, parameterNames: 'literals', optionNumbers: true, temporaryRecords: true });
  for (const row of ['DO Foo := 1', 'DO Kind := Kind', "DO Paint('B'", "DO Clash := ''"]) {
    expect(await hinted(row), row).not.toContain('‹');
  }
});
