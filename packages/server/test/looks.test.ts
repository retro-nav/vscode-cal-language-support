// Colours, hints and occurrences through the protocol (specs/002-meaning.md: B1, B6, B8, B15; F-HL-2, F-INL-1, F-INL-4, F-NAV-5).
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, expect, test } from 'vitest';
import {
  type DocumentHighlight,
  DocumentHighlightKind,
  type InlayHint,
  type Range,
  type SemanticTokensLegend,
} from 'vscode-languageserver/node';
import {
  connectEditor,
  initialize,
  lineWith,
  makeTemporaryFolder,
  openDocument,
  positionOf,
  withCrLf,
} from './editor.ts';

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
const lines = UNIT.split('\n');
const folder = makeTemporaryFolder();
const uri = pathToFileURL(join(folder, 'unit.cal')).href;
const textDocument = { uri };
const editor = connectEditor();
let refreshes = 0;
let legend: SemanticTokensLegend;
editor.onRequest('workspace/semanticTokens/refresh', () => {
  refreshes++;
  return null;
});
editor.onRequest('workspace/inlayHint/refresh', () => null);
editor.listen();
const lineOf = (lineText: string) => lineWith(lines, lineText);
const wholeText: Range = { start: { line: 0, character: 0 }, end: { line: lines.length, character: 0 } };

/** `parameter Boat`, `property+modification No.`: the colours of one line. */
async function coloursIn(lineText: string, range = wholeText) {
  const { data } = await editor.sendRequest<{ data: number[] }>('textDocument/semanticTokens/range', {
    textDocument,
    range,
  });
  const found: string[] = [];
  let line = 0;
  let column = 0;
  for (let i = 0; i < data.length; i += 5) {
    const [down, right, length, type, modifierBits] = data.slice(i, i + 5);
    line += down;
    column = down ? right : column + right;
    if (line === lineOf(lineText)) {
      const modifiers = legend.tokenModifiers.filter((_, bit) => modifierBits & (1 << bit));
      found.push(`${[legend.tokenTypes[type], ...modifiers].join('+')} ${lines[line].slice(column, column + length)}`);
    }
  }
  return found;
}
/** The line with its hints in ‹›. */
async function withHints(lineText: string) {
  const line = lineOf(lineText);
  const hints = await editor.sendRequest<InlayHint[]>('textDocument/inlayHint', {
    textDocument,
    range: { start: { line, character: 0 }, end: { line: line + 1, character: 0 } },
  });
  let text = lines[line];
  for (const { position, label } of hints.filter((hint) => hint.position.line === line).reverse()) {
    const shown = typeof label === 'string' ? label : label[0].value;
    text = `${text.slice(0, position.character)}‹${shown}›${text.slice(position.character)}`;
  }
  return text.trim();
}
/** `22 BEGIN`: what is marked with the cursor on `word`, by line, with `=` for a write and `:` for where it is given. */
async function occurrencesOf(lineText: string, word: string) {
  const position = positionOf(lines, lineText, word);
  const highlights = await editor.sendRequest<DocumentHighlight[] | null>('textDocument/documentHighlight', {
    textDocument,
    position,
  });
  return highlights
    ?.sort((a, b) => a.range.start.line - b.range.start.line || a.range.start.character - b.range.start.character)
    .map(
      ({ range: { start, end }, kind }) =>
        `${start.line - position.line} ${lines[start.line].slice(start.character, end.character)}${KIND_SIGNS.get(kind!) ?? ''}`,
    );
}
const KIND_SIGNS = new Map<number, string>([
  [DocumentHighlightKind.Write, '='],
  [DocumentHighlightKind.Text, ':'],
]);
beforeAll(async () => {
  writeFileSync(join(folder, 'table.txt'), withCrLf(TABLE));
  const { capabilities } = await initialize(editor, [folder], {
    workspace: { semanticTokens: { refreshSupport: true }, inlayHint: { refreshSupport: true } },
  });
  legend = capabilities.semanticTokensProvider!.legend;
  await openDocument(editor, uri, withCrLf(UNIT));
  await editor.sendNotification('initialized', {});
});
afterAll(() => {
  editor.dispose();
  rmSync(folder, { recursive: true, force: true });
});

test('Q-PER-5: colours are asked for again when the index is ready', async () => {
  await expect.poll(() => refreshes, { timeout: 30_000 }).toBeGreaterThan(0);
});

test('F-HL-2: parameters, globals, locals, fields and platform functions differ; what is written is marked', async () => {
  expect(await coloursIn('PROCEDURE Count@1')).toEqual([
    'function+declaration Count',
    'parameter+declaration Boat',
    'parameter+declaration "My Step"',
  ]);
  expect(await coloursIn('Total += "My Step"')).toEqual(['variable+modification+global Total', 'parameter "My Step"']);
  expect(await coloursIn('FOR i := 1')).toEqual(['variable+modification i']);
  expect(await coloursIn(`Boat."No." := 'x'`)).toEqual([
    'variable+global+temporary Boat',
    'property+modification "No."',
  ]);
  expect(await coloursIn('Boat.INSERT')).toEqual(['variable+global+temporary Boat', 'function+defaultLibrary INSERT']);
  expect(await coloursIn('Kind::Motor: EXIT')).toEqual(['parameter Boat', 'property Kind', 'enumMember Motor']);
});

test('OBJ-014, F-HL-2: an obsolete field is deprecated; a text constant is read only', async () => {
  expect(await coloursIn('ERROR(Text001')).toEqual([
    'function+defaultLibrary ERROR',
    'variable+readonly+global Text001',
    'parameter Boat',
    'property+deprecated "Old Name"',
  ]);
});

test('B6: what is not known keeps the colour of the grammar', async () => {
  expect(await coloursIn('Ghost.Sail')).toEqual(['variable Ghost', 'variable+global Total']);
});

test('F-WSP-12: names from objects outside the number ranges; one of our fields in a table of others is ours', async () => {
  const setNumberRanges = (numberRanges: unknown) =>
    editor.sendNotification('workspace/didChangeConfiguration', { settings: { cal: { numberRanges } } });
  await setNumberRanges(['50001..50099', '4']);
  expect(await coloursIn(`Boat."No." := 'x'`)).toEqual([
    'variable+global+temporary Boat',
    'property+modification+outside "No."',
  ]);
  expect(await coloursIn("WITH Ship DO Clash := ''")).toEqual([
    'variable+temporary Ship',
    'property+modification Clash',
  ]);
  expect(await coloursIn("Paint('RED'")).toEqual([
    'function Paint',
    'variable+temporary Ship',
    'property+outside Kind',
    'enumMember Sail',
  ]);
  expect(await coloursIn('PROCEDURE Count@1')).toEqual([
    'function+declaration Count',
    'parameter+declaration Boat',
    'parameter+declaration "My Step"',
  ]);
  for (const noRanges of [[], undefined, 'x', ['a..b', 7]]) {
    await setNumberRanges(noRanges);
    expect(await coloursIn('Boat."No."')).toEqual(['variable+global+temporary Boat', 'property+modification "No."']);
  }
});

test('F-HL-2: only the part that was asked for', async () => {
  const line = lineOf('Total := 0');
  const range = { start: { line, character: 0 }, end: { line, character: 20 } };
  expect(await coloursIn('Total := 0', range)).toEqual(['variable+modification+global Total']);
  expect(await coloursIn('Total += "My Step"', range)).toEqual([]);
});

test('B1, F-INL-1: the name behind every number of an object, also in a list of permissions', async () => {
  expect(await withHints('Ghost@1003')).toBe('Ghost@1003 : Record 50099;');
  expect(await withHints('PROCEDURE Count')).toBe(
    'PROCEDURE Count@1(Boat@1000 : Record 50000‹Boat Of Mine›;"My Step"@1001 : Integer) : Integer;',
  );
  expect(await withHints('TableNo=')).toBe('TableNo=50000‹Boat Of Mine›;');
  expect(await withHints('Permissions=')).toBe('Permissions=TableData 50000‹Boat Of Mine›=r,');
  expect(await withHints('OBJECT Codeunit')).toBe('OBJECT Codeunit 50001 Yard');
});

test('B8, F-INL-4: what a text constant says, where it is used', async () => {
  expect(await withHints('ERROR(Text001')).toBe('ERROR(Text001‹%1 is gone.›,Boat."Old Name");');
  expect(await withHints('Text001@2')).not.toContain('‹');
});

test('B15: each hint has its own setting, and only that one disappears', async () => {
  const setHints = (hints: object) =>
    editor.sendNotification('workspace/didChangeConfiguration', { settings: { cal: { hints } } });
  await setHints({ objectNames: false });
  expect(await withHints('TableNo=')).toBe('TableNo=50000;');
  expect(await withHints('ERROR(Text001')).toContain('‹%1 is gone.›');
  await setHints({ textConstants: false });
  expect(await withHints('TableNo=')).toContain('‹Boat Of Mine›');
  expect(await withHints('ERROR(Text001')).not.toContain('‹');
  await setHints({});
});

test('F-NAV-5: occurrences are those of the same thing, with writes', async () => {
  expect(await occurrencesOf('Total += ', 'Total')).toEqual(['-11 Total:', '0 Total=', '8 Total', '15 Total=']);
  // The parameter and the global of one name are two things (DCL-001).
  expect(await occurrencesOf('CASE Boat.Kind', 'Boat')).toEqual(['-13 Boat:', '0 Boat', '1 Boat', '5 Boat']);
  expect(await occurrencesOf('Boat.INSERT', 'Boat')).toEqual(['-29 Boat:', '-2 Boat', '0 Boat']);
  expect((await occurrencesOf('TableNo=', '50000'))!.map((occurrence) => occurrence.replace(/^\S+ /, ''))).toEqual([
    '50000',
    '50000',
    'Record 50000',
    'Record 50000',
    'Record 50000',
    'Record 50000',
  ]);
});

test('F-NAV-5: a name that is not known marks nothing, and never the words that look alike', async () => {
  expect(await occurrencesOf('Ghost.Sail', 'Sail')).toEqual([]);
});

test('F-NAV-5, STM-040, STM-041: words that belong together', async () => {
  expect(await occurrencesOf('IF i = 5', 'IF')).toEqual(
    ['0 IF', '0 THEN', '2 ELSE'].map((occurrence) => `${occurrence}:`),
  );
  expect(await occurrencesOf('FOR i', 'FOR')).toEqual(
    ['0 FOR', '0 TO', '0 DO', '2 BREAK'].map((occurrence) => `${occurrence}:`),
  );
  expect(await occurrencesOf('FOR i', 'BEGIN')).toEqual(['0 BEGIN:', '7 END:']);
  expect(await occurrencesOf('WHILE TRUE', 'WHILE')).toEqual(['0 WHILE:', '0 DO:', '1 BREAK:']);
  expect(await occurrencesOf('CASE Boat.Kind', 'CASE')).toEqual(['0 CASE:', '0 OF:', '2 ELSE:', '3 END:']);
  expect(await occurrencesOf('ELSE EXIT', 'ELSE')).toEqual(['-2 CASE:', '-2 OF:', '0 ELSE:', '1 END:']);
  expect(await occurrencesOf('ELSE EXIT', 'EXIT')).toEqual(['-15 PROCEDURE:', '-1 EXIT:', '0 EXIT:']);
});

/** Only the hints that are named here. */
const showOnly = (hints: object) =>
  editor.sendNotification('workspace/didChangeConfiguration', {
    settings: { cal: { hints: { objectNames: false, textConstants: false, ...hints } } },
  });
test('Q-USE-1: only names of objects and text constants are shown unless somebody asks for more', async () => {
  await editor.sendNotification('workspace/didChangeConfiguration', { settings: {} });
  for (const lineText of ["Paint('RED'", 'Ship.INSERT(TRUE)', '"Old Name" := Colour']) {
    expect(await withHints(lineText)).not.toContain('‹');
  }
});

test('C11, F-INL-2: names of parameters before literals, not before what says them already', async () => {
  await showOnly({ parameterNames: 'literals' });
  expect(await withHints("Paint('RED'")).toBe("Paint(‹Colour:›'RED',‹Coats:›-2,‹Dry:›TRUE,Ship.Kind::Sail);");
  expect(await withHints('Paint(Colour,')).not.toContain('‹');
  expect(await withHints('3,FALSE,1)')).toBe('‹Coats:›3,‹Dry:›FALSE,‹Hull Form:›1);'); // the call begins on the line above
  expect(await withHints('Ship.INSERT(TRUE)')).toBe('Ship.INSERT(‹RunTrigger:›TRUE);');
  expect(await withHints('ROUND(Sum')).toBe('Sum := ROUND(Sum,‹Precision:›0.01);');
  expect(await withHints('COPYSTR(')).toBe("Colour := COPYSTR('x',‹Position:›1,‹Length:›2);");
  expect(await withHints("MESSAGE('a'")).not.toContain('‹');
  await showOnly({ parameterNames: 'all' });
  expect(await withHints('Paint(Colour,')).toBe('Paint(Colour,Coats,NOT Dry,‹Hull Form:›Ship.Kind);');
  expect(await withHints('Paint(FORMAT')).toBe('Paint(‹Colour:›FORMAT(5),‹Coats:›Sum,Dry,‹Hull Form:›Real.Kind);');
});

test('F-INL-3, PRP-054: the number of an option, counted from the blank one', async () => {
  await showOnly({ optionNumbers: true });
  expect(await withHints("Paint('RED'")).toBe("Paint('RED',-2,TRUE,Ship.Kind::Sail‹2›);");
  expect(await withHints('Boat.Kind::Motor')).toContain('Motor‹1›:');
  expect(await withHints('IF Ship.Kind = 1')).not.toContain('‹');
});

test('F-INL-5, STM-030: the record behind a name in WITH, the inner one first', async () => {
  await showOnly({ withRecords: true });
  expect(await withHints('"Old Name" := Colour')).toBe('"Old Name"‹Ship› := Colour;');
  expect(await withHints('"No." := \'y\'')).toBe('"No."‹Real› := \'y\';');
  expect(await withHints('Ship.INSERT(TRUE)')).not.toContain('‹');
});

test('F-INL-6: a change that stays in memory, with and without the record before it', async () => {
  await showOnly({ temporaryRecords: true });
  expect(await withHints('Ship.INSERT(TRUE)')).toBe('Ship.INSERT‹temporary›(TRUE);');
  expect(await withHints('        MODIFY;')).toBe('MODIFY‹temporary›;');
  expect(await withHints('Real.DELETE')).not.toContain('‹');
});

test('RES-004, OQ-14: no hint where hover would say that it is not certain', async () => {
  await showOnly({ withRecords: true, parameterNames: 'literals', optionNumbers: true, temporaryRecords: true });
  for (const lineText of ['DO Foo := 1', 'DO Kind := Kind', "DO Paint('B'", "DO Clash := ''"]) {
    expect(await withHints(lineText), lineText).not.toContain('‹');
  }
});
