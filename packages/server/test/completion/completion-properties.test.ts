// Completion of the names of properties and triggers, and what hover says about them (F-CMP-5, F-CMP-7, F-HOV-6).
import { expect, test } from 'vitest';
import { InsertTextMode } from 'vscode-languageserver/node';
import { changesOnAccept, editOf, hoverAt, itemsAt, labelsAt, withLabel } from './completion-editor.ts';
import { cranePageWith, craneTableWith, yardWith } from './completion-fixtures.ts';

test('F-CMP-5, FMT-041: properties of this kind of field that it does not have yet', async () => {
  const all = await labelsAt(craneTableWith('Decimal       ;MinValue=0;Dec│'));
  expect(all).toEqual(expect.arrayContaining(['DecimalPlaces', 'CaptionML', 'CalcFormula']));
  for (const unwanted of ['MinValue', 'OptionString', 'SourceTable', 'Caption']) {
    expect(all, unwanted).not.toContain(unwanted);
  }
  expect(await labelsAt(craneTableWith('Option        ;│'))).toContain('OptionString');
  expect(await labelsAt(craneTableWith('Dec│'))).not.toContain('DecimalPlaces');
  expect(await labelsAt(craneTableWith('Decimal', 'Look│'))).toContain('LookupPageID');
  expect(await changesOnAccept(craneTableWith('Decimal       ;Dec│'), 'DecimalPlaces')).toEqual([
    '-    { 3   ;   ;Load                ;Decimal       ;Dec }',
    '+    { 3   ;   ;Load                ;Decimal       ;DecimalPlaces= }',
  ]);
  expect(await changesOnAccept(craneTableWith('Decimal       ;Dec│=2:5'), 'DecimalPlaces')).toEqual([
    '-    { 3   ;   ;Load                ;Decimal       ;Dec=2:5 }',
    '+    { 3   ;   ;Load                ;Decimal       ;DecimalPlaces=2:5 }',
  ]);
  expect(await labelsAt(cranePageWith('', ';\n                Vis│'))).toContain('Visible');
});

test('F-CMP-7, FMT-030: a trigger with its END under its BEGIN', async () => {
  const item = withLabel(await itemsAt(craneTableWith('Decimal', 'OnIns│')), 'OnInsert');
  expect(editOf(item).newText).toBe('OnInsert=BEGIN\n               $0\n             END;\n');
  expect(item?.insertTextMode).toBe(InsertTextMode.asIs);
  expect(await labelsAt(craneTableWith('Decimal       ;On│'))).toContain('OnValidate');
});

test('F-CMP-5: on an empty line behind a finished property the next one is offered', async () => {
  for (const before of [
    'Editable=No;',
    'SourceTableView=SORTING(No.);',
    'OnOpenPage=BEGIN\n               END;\n',
    'DataCaptionFields=No.;',
  ]) {
    const all = await labelsAt(cranePageWith(`${before}\n    │`));
    expect(all, before).toEqual(expect.arrayContaining(['CaptionML', 'PageType']));
    expect(all, before).not.toContain('WHERE');
    expect(all, before).not.toContain(before.split('=')[0]);
  }
  expect(await labelsAt(craneTableWith('Decimal       ;MinValue=0; │'))).toContain('DecimalPlaces');
  expect(await labelsAt(craneTableWith('Decimal       ;MinValue=0;│'))).toContain('DecimalPlaces');
});

test('F-CMP-5: no properties outside the braces of their section', async () => {
  for (const marked of [
    cranePageWith('').replace('PROPERTIES', 'PROP│ERTIES'),
    cranePageWith('').replace('\n  CONTROLS', '│\n  CONTROLS'),
  ]) {
    expect(await labelsAt(marked)).toEqual([]);
  }
});

test('F-CMP-5: nothing in captions and in comments', async () => {
  expect(await labelsAt(cranePageWith('CaptionML=ENU=Vis│'))).toEqual([]);
});

test('F-HOV-6: what a property, a trigger and an attribute are for', async () => {
  expect(await hoverAt(craneTableWith('Decimal       ;Field│Class=FlowField'))).toMatch(
    /FieldClass[\s\S]*Values: `Normal` · `FlowField` · `FlowFilter`[\s\S]*learn\.microsoft/,
  );
  expect(await hoverAt(craneTableWith('Decimal', '│OnInsert=BEGIN\n             END;\n'))).toContain('Trigger');
  expect(
    await hoverAt(yardWith('').replace('    LOCAL PROCEDURE Other', '    [Try│Function]\n    LOCAL PROCEDURE Other')),
  ).toContain('Catches errors');
  expect(await hoverAt(craneTableWith('Decimal       ;FieldClass=Flow│Field'))).toBeUndefined();
});
