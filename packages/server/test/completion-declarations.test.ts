// Completion of types, new variables, statements and functions, through the protocol (specs/003-writing.md: C8, C9; F-CMP-6, F-CMP-7).
import { expect, test } from 'vitest';
import { InsertTextFormat } from 'vscode-languageserver/node';
import {
  changesOnAccept,
  editOf,
  itemsAt,
  itemsInCode,
  labelsAt,
  labelsInCode,
  labelsOf,
  originOf,
  withLabel,
} from './completion-editor.ts';
import { yardWith, yardWithout } from './completion-fixtures.ts';

test('C8, F-CMP-6, TYP-012: an object by its name, written as its number', async () => {
  const marked = yardWithout('Ghost@1002 : Record 50099;', 'Ghost@1002 : Record harb│;');
  expect(await changesOnAccept(marked, 'Harbour Master')).toEqual([
    '-      Ghost@1002 : Record harb;',
    '+      Ghost@1002 : Record 50001;',
  ]);
  expect(await labelsAt(marked)).toEqual(['Harbour Master']);
  expect(await labelsAt(yardWithout('Ghost@1002 : Record 50099;', 'Ghost@1002 : Record 5000│;'))).toEqual([
    'Boat',
    'Harbour Master',
  ]);
  expect(
    await changesOnAccept(yardWithout('Ghost@1002 : Record 50099;', 'Ghost@1002 : harb│'), 'Harbour Master'),
  ).toEqual(['-      Ghost@1002 : harb', '+      Ghost@1002 : Record 50001']);
  expect(await labelsAt(yardWithout('Ghost@1002 : Record 50099;', 'Ghost@1002 : Codeunit boat│'))).toEqual([
    'Boat-Post',
  ]);
});

test('F-CMP-6: types behind a colon, in every kind of declaration, and nowhere else', async () => {
  for (const [declaration, replacement] of [
    ['Total@2 : Decimal', 'Total@2 : │'],
    ['Depth@1001 : Integer', 'Depth@1001 : │'],
    [' : Boolean;', ' : │;'],
    ['Speed@1000 : Integer', 'Speed@1000 : │'],
    ['Boats@1003 : ARRAY [3] OF Record 50000', 'Boats@1003 : ARRAY [3] OF │'],
  ] as const) {
    const labels = await labelsAt(yardWithout(declaration, replacement));
    expect(labels, replacement).toContain('Decimal');
    expect(labels, replacement).toContain('Record');
  }
  expect(await labelsInCode('Boat.Kind:│')).not.toContain('Decimal');
  expect(await labelsInCode('CASE Depth OF\n        1:│')).not.toContain('Decimal');
});

test('C9, DCL-004, FMT-060: a new variable gets a free number at the end of its section, and nothing else changes', async () => {
  expect(await changesOnAccept(yardWith('harb│'), 'HarbourMaster')).toEqual([
    '-        harb',
    '+      HarbourMaster@1004 : Record 50001;',
    '+        HarbourMaster',
  ]);
  expect(await changesOnAccept(yardWith('boatc│'), 'BoatCard')).toEqual([
    '-        boatc',
    '+      BoatCard@1004 : Page 50010;',
    '+        BoatCard',
  ]);
  expect(await labelsInCode('Boat│')).not.toContain('Boat2'); // a variable of this table is there already
});

test('Q-COR-3, LEX-005: an object whose name needs quotes gets no variable, and the list still comes', async () => {
  const all = await itemsInCode('regio│');
  expect(all.length).toBeGreaterThan(0);
  expect(all.filter((item) => originOf(item) === 'new variable')).toEqual([]);
});

test('F-CMP-6: the whole word behind a colon is replaced, not only what stands before the cursor', async () => {
  const declaration = 'Ghost@1002 : Record 50099;';
  const removed = '-      ';
  for (const [type, label, newType] of [
    ['Record │23;', 'Boat', 'Record 50000;'],
    ['Record 5│23;', 'Boat', 'Record 50000;'],
    ['Record Harb│our;', 'Harbour Master', 'Record 50001;'],
    ['Record "Harb│our Master";', 'Harbour Master', 'Record 50001;'],
    ['Int│eger;', 'Integer', 'Integer;'],
    ['Record │ SECURITYFILTERING(Filtered);', 'Boat', 'Record 50000 SECURITYFILTERING(Filtered);'],
  ] as const) {
    const changes = await changesOnAccept(yardWithout(declaration, `Ghost@1002 : ${type}`), label);
    expect(
      changes.filter((line) => !line.startsWith(removed)),
      type,
    ).toEqual(type === 'Int│eger;' ? [] : [`+      Ghost@1002 : ${newType}`]);
  }
});

test('F-CMP-6: no types in comments and in the documentation', async () => {
  for (const comment of ['// see (x: harb│', '{ Old: harb│ }', '{ first\n      Old: harb│\n      }']) {
    expect(await itemsAt(yardWithout('Ghost@1002 : Record 50099;', comment)), comment).toEqual([]);
  }
  expect(
    await itemsAt(
      yardWith('').replace('    BEGIN\n    END.\n', '    BEGIN\n    {\n      Fix: harb│\n    }\n    END.\n'),
    ),
  ).toEqual([]);
});

test('C9: in a trigger, and where there is no section yet', async () => {
  expect(await changesOnAccept(yardWith('', 'harb│'), 'HarbourMaster')).toEqual([
    '-            harb',
    '+            HarbourMaster@1001 : Record 50001;',
    '+            HarbourMaster',
  ]);
  const withoutVariables = yardWith('').replace(
    '(Elsewhere@1000 : Integer);\n    BEGIN\n',
    '(Elsewhere@1000 : Integer);\n    BEGIN\n      harb│\n',
  );
  expect(await changesOnAccept(withoutVariables, 'HarbourMaster')).toEqual([
    '-      harb',
    '+      HarbourMaster@1001 : Record 50001;',
    '+      HarbourMaster',
  ]);
  const triggerWithoutVariables = yardWith('').replace(/OnRun=VAR[\s\S]*?BEGIN\n/, 'OnRun=BEGIN\n            harb│\n');
  expect(await changesOnAccept(triggerWithoutVariables, 'HarbourMaster')).toEqual([
    '-    OnRun=BEGIN',
    '-            harb',
    '+    OnRun=VAR',
    '+            HarbourMaster@1000 : Record 50001;',
    '+          BEGIN',
    '+            HarbourMaster',
  ]);
});

test('F-CMP-7: statements only where one can begin', async () => {
  const snippetsAt = async (line: string) =>
    labelsOf((await itemsInCode(line)).filter((item) => item.insertTextFormat === InsertTextFormat.Snippet));
  expect(await snippetsAt('│')).toContain('CASE … OF');
  expect(await snippetsAt('IF TRUE THEN │')).toContain('CASE … OF');
  expect(await snippetsAt('Total := │')).toEqual([]);
  expect(await snippetsAt('Boat.│')).toEqual([]);
});

test('F-CMP-7, STM-002: a block before ELSE ends without a semicolon', async () => {
  const blockAt = async (line: string) => editOf(withLabel(await itemsInCode(line), 'BEGIN … END')).newText;
  expect(await blockAt('IF TRUE THEN │')).toBe('BEGIN\n\t$0\nEND;');
  expect(await blockAt('IF TRUE THEN │\n        // or\n        ELSE EXIT;')).toBe('BEGIN\n\t$0\nEND');
});

test('F-CMP-7: no function between the variables of an object, but behind them', async () => {
  const labelsBehind = (declaration: string) =>
    labelsAt(yardWith('; END;').replace(declaration, `${declaration}\n    pro│\n`));
  for (const declaration of ['      Total@2 : Decimal;', "Text002@4 : TextConst 'ENU=Done.';"]) {
    expect(await labelsBehind(declaration), declaration).not.toContain('PROCEDURE');
  }
  expect(await labelsBehind('Post@5 : Codeunit 50002;')).toContain('PROCEDURE');
});

test('F-CMP-7, DCL-041, DCL-042: a subscriber has the parameters of its publisher, and a free number', async () => {
  const betweenFunctions = yardWith('; END;').replace(
    '    LOCAL PROCEDURE Other@2',
    '    even│\n\n    LOCAL PROCEDURE Other@2',
  );
  const all = await itemsAt(betweenFunctions);
  const item = withLabel(all, '[EventSubscriber] OnAfterPost');
  expect(originOf(item)).toBe('Codeunit 50002 Boat-Post');
  expect(editOf(item).newText).toBe(
    '[EventSubscriber(Codeunit,50002,OnAfterPost)]\nLOCAL PROCEDURE ${1:OnAfterPost}@3(VAR Sender@1000 : Codeunit 50002;VAR Boat@1001 : Record 50000;"To Date"@1002 : Date);\nBEGIN\n\t$0\nEND;\n',
  );
  expect(labelsOf(all)).toContain('[EventSubscriber] OnAfterInsertEvent');
  expect(all.map((item) => item.filterText)).not.toContain('PROCEDURE');
  for (const typed of ['[Conf│', '[Conf│]']) {
    // the editor closes the bracket by itself
    const handler = withLabel(await itemsAt(betweenFunctions.replace('even│', typed)), '[ConfirmHandler]');
    const { range } = editOf(handler);
    expect(range.end.character - range.start.character).toBe(typed.length - 1);
  }
});
