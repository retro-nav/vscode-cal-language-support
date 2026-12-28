// Completion inside the values of properties: objects, fields, formulas, views and filters (F-CMP-5).
import { expect, test } from 'vitest';
import type { Hover } from 'vscode-languageserver/node';
import { askAt, changesOnAccept, editOf, itemsAt, itemsInCode, labelsAt, labelsOf, show } from './completion-editor.ts';
import { cranePageWith, craneTableWith, yardWith } from './completion-fixtures.ts';
import { positionOf } from './editor.ts';

const lastChangeOnAccept = async (marked: string, label: string) => (await changesOnAccept(marked, label)).at(-1);

test('F-CMP-5: values that a property allows', async () => {
  expect(await labelsAt(craneTableWith('Decimal       ;NotBlank=│', ''), '=')).toEqual(['Yes', 'No']);
  expect(await labelsAt(craneTableWith('Decimal       ;FieldClass=│'))).toEqual(
    expect.arrayContaining(['Normal', 'FlowField', 'FlowFilter']),
  );
  expect(await changesOnAccept(craneTableWith('Decimal       ;NotBlank=N│o'), 'Yes')).toEqual([
    '-    { 3   ;   ;Load                ;Decimal       ;NotBlank=No }',
    '+    { 3   ;   ;Load                ;Decimal       ;NotBlank=Yes }',
  ]);
  expect(await itemsInCode('Total :=│', '=')).toEqual([]);
});

test('F-CMP-5, PRP-001: objects in the spelling of their property', async () => {
  expect(await changesOnAccept(craneTableWith('Decimal', 'LookupPageID=Boat│;'), 'Boat Card')).toEqual([
    '-    LookupPageID=Boat;',
    '+    LookupPageID=Page50010;',
  ]);
  expect(await changesOnAccept(cranePageWith('Permissions=TableData 18=r,Harb│'), 'Harbour Master')).toEqual([
    '-    Permissions=TableData 18=r,Harb',
    '+    Permissions=TableData 18=r,TableData 50001=',
  ]);
  const codeunit = yardWith('').replace('TableNo=50000', 'TableNo=Harb│');
  expect(await changesOnAccept(codeunit, 'Harbour Master')).toEqual(['-    TableNo=Harb;', '+    TableNo=50001;']);
});

test('F-CMP-5, PRP-013, PRP-020: names in formulas and views come from the table that they belong to', async () => {
  const field = (value: string) => craneTableWith(`Decimal       ;${value}`);
  expect(await labelsAt(field('CalcFormula=│'))).toEqual(expect.arrayContaining(['Sum', 'Lookup', 'Exist']));
  expect(await labelsAt(field('CalcFormula=Lookup(Harb│'))).toContain('Harbour Master');
  expect(await changesOnAccept(field('TableRelation=Harb│'), 'Harbour Master')).toEqual([
    '-    { 3   ;   ;Load                ;Decimal       ;TableRelation=Harb }',
    '+    { 3   ;   ;Load                ;Decimal       ;TableRelation="Harbour Master" }',
  ]);
  expect(await labelsAt(field('CalcFormula=Lookup(Boat.│'), '.')).toEqual(['No.', 'Name', 'Kind', 'To', 'Old Name']);
  expect(await labelsAt(field('CalcFormula=Lookup(Boat.Name WHERE (N│'))).toContain('No.');
  const ownFields = await labelsAt(field('CalcFormula=Lookup(Boat.Name WHERE (No.=FIELD(│'));
  expect(ownFields).toEqual(['No.', 'Boat No.', 'Load']);
  expect(await labelsAt(field('CalcFormula=Lookup(Boat.Name WHERE (Kind=CONST(│'))).toEqual(
    expect.arrayContaining(['Motor', 'Sailing Boat']),
  );
  expect(await labelsAt(cranePageWith('SourceTableView=SORTING(│)'), '(')).toEqual([
    'No.',
    'Name',
    'Kind',
    'To',
    'Old Name',
  ]);
  expect(await labelsAt(cranePageWith('SourceTableView=SORTING(No.) WHERE(Kind=FILTER(Motor|│'))).toContain(
    'Sailing Boat',
  );
  expect(await labelsAt(field('TableRelation=Unheard.│'))).toEqual([]);
  expect(await labelsAt(field('TableRelation=IF (│'), '(')).toEqual(['No.', 'Boat No.', 'Load']);
  expect(await labelsAt(field('TableRelation=IF (Load=CONST(1)) Harb│'))).toContain('Harbour Master');
});

test('F-CMP-5, F-HOV-6: a name that means something else here', async () => {
  const xmlPortWith = (property: string) => `OBJECT XMLport 50022 Crates\n{\n  PROPERTIES\n  {\n    ${property}\n  }\n}\n`;
  expect(await labelsAt(xmlPortWith('Format=│'))).toEqual(['Xml', 'Variable Text', 'Fixed Text']);
  expect(await labelsAt(xmlPortWith('Name│'))).not.toContain('NamespacePrefix');
  expect(
    await labelsAt(
      cranePageWith(
        'ActionList=ACTIONS\n    {\n      { 3   ;0   ;ActionContainer;\n                      ActionContainerType=│ }\n    }',
      ),
    ),
  ).toContain('RelatedInformation');
});

test('F-CMP-5, PRP-002: the whole old name is replaced, and nothing else', async () => {
  const inField = async (value: string, label: string) =>
    (await lastChangeOnAccept(craneTableWith(`Decimal       ;${value}`), label))!.replace(/^.*;Decimal {7};| }$/g, '');
  expect(await inField('CalcFormula=Lookup(Boat.│Old Name WHERE (No.=FIELD(No.)))', 'No.')).toBe(
    'CalcFormula=Lookup(Boat.No. WHERE (No.=FIELD(No.)))',
  );
  expect(await inField('CalcFormula=Lookup(Boat.Ol│d Name WHERE (No.=FIELD(No.)))', 'Name')).toBe(
    'CalcFormula=Lookup(Boat.Name WHERE (No.=FIELD(No.)))',
  );
  expect(await inField('CalcFormula=Lookup(Boat.Name WHERE (No.=FIELD(│Boat No.)))', 'No.')).toBe(
    'CalcFormula=Lookup(Boat.Name WHERE (No.=FIELD(No.)))',
  );
  expect(await inField('CalcFormula=Lookup(Boat.Name WHERE (Kind=CONST(Sail│ing Boat)))', 'Motor')).toBe(
    'CalcFormula=Lookup(Boat.Name WHERE (Kind=CONST(Motor)))',
  );
  expect(await inField('TableRelation=│"Harbour Master".Code', 'Boat')).toBe('TableRelation=Boat.Code');
  expect(await inField('CalcFormula=Lookup(Boat.Name WHERE (Kind=FILTER(Motor|Sa│il|End)))', 'Sailing Boat')).toBe(
    'CalcFormula=Lookup(Boat.Name WHERE (Kind=FILTER(Motor|Sailing Boat|End)))',
  );
  expect(await inField('CalcFormula=Lookup(Boat.Name WHERE (Kind=FILTER(Motor..Sail│ing Boat|End)))', 'End')).toBe(
    'CalcFormula=Lookup(Boat.Name WHERE (Kind=FILTER(Motor..End|End)))',
  );
  expect(await inField('CalcFormula=Lookup(Boat.Name WHERE (Kind=FILTER(<>│)))', 'End')).toBe(
    'CalcFormula=Lookup(Boat.Name WHERE (Kind=FILTER(<>End)))',
  );
  expect(await inField('CalcFormula=Lookup(Boat.Name WH│)', 'WHERE')).toBe('CalcFormula=Lookup(Boat.Name WHERE ($0))');
  expect(await inField('TableRelation=Boat WH│', 'WHERE')).toBe('TableRelation=Boat WHERE ($0)');
  expect(await inField('TableRelation=IF (Load=CONST(1)) Boat EL│', 'ELSE')).toBe(
    'TableRelation=IF (Load=CONST(1)) Boat ELSE',
  );
  expect(await changesOnAccept(cranePageWith('SourceTableView=SORTING(No│.) ORDER(Ascending);'), 'Name')).toEqual([
    '-    SourceTableView=SORTING(No.) ORDER(Ascending);',
    '+    SourceTableView=SORTING(Name) ORDER(Ascending);',
  ]);
  expect(await changesOnAccept(cranePageWith('SourceTableView=SORTING(No.) WH│'), 'WHERE')).toEqual([
    '-    SourceTableView=SORTING(No.) WH',
    '+    SourceTableView=SORTING(No.) WHERE($0)',
  ]);
  expect(await labelsAt(cranePageWith('SourceTableView=SORTING(No.) │'))).toEqual(['ORDER', 'WHERE']);
  expect(await labelsAt(cranePageWith('SourceTableView=SORTING(No.) ORDER(│)'), '(')).toEqual([
    'Ascending',
    'Descending',
  ]);
  expect(
    await labelsAt(craneTableWith('Decimal       ;TableRelation=IF (Load=CONST(1)) Boat\n                    │')),
  ).toEqual(expect.arrayContaining(['WHERE', 'ELSE']));
  expect(await labelsAt(craneTableWith('Decimal       ;NotBlank=Yes\n                    │'))).toEqual([]);
});

test('F-CMP-5, PRP-010: right of = only words, and the parentheses around it stay', async () => {
  const field = (value: string) => craneTableWith(`Decimal       ;CalcFormula=Lookup(Boat.Name WHERE (${value}))`);
  expect(await labelsAt(field('No.=│'), '=')).toEqual(['FIELD', 'CONST', 'FILTER']);
  expect(await changesOnAccept(field('No.=│'), 'FIELD')).toEqual([
    expect.anything(),
    '+    { 3   ;   ;Load                ;Decimal       ;CalcFormula=Lookup(Boat.Name WHERE (No.=FIELD($0))) }',
  ]);
  expect(await changesOnAccept(field('No.=FIELD(│)'), 'Load')).toEqual([
    expect.anything(),
    '+    { 3   ;   ;Load                ;Decimal       ;CalcFormula=Lookup(Boat.Name WHERE (No.=FIELD(Load))) }',
  ]);
});

test('F-CMP-5, PRP-055: behind >= in a filter stand members, and a group keeps its parentheses', async () => {
  const filter = (value: string) => cranePageWith(`SourceTableView=WHERE(Kind=FILTER(${value}))`);
  const written = (value: string, label: string) => lastChangeOnAccept(filter(value), label);
  for (const value of ['>=│', '<>Motor|<=│']) {
    const all = await labelsAt(filter(value));
    expect(all, value).toContain('Motor');
    expect(all, value).not.toContain('FIELD');
  }
  expect(await written('(Motor|Sail│ing Boat)', 'End')).toBe('+    SourceTableView=WHERE(Kind=FILTER((Motor|End)))');
  const formulaWithFilter = (value: string) =>
    craneTableWith(
      `Option        ;OptionString=Barge (Old),Motor,Sailing Boat }\n    { 4   ;   ;Fee                 ;Decimal       ;CalcFormula=Lookup("Crane".Load WHERE (Load=FILTER(${value})))`,
    );
  expect((await lastChangeOnAccept(formulaWithFilter('(Motor|Sail│ing Boat)'), 'Barge (Old)'))).toContain(
    'FILTER((Motor|Barge (Old))))',
  );
  expect((await lastChangeOnAccept(formulaWithFilter('Motor|(Sail│ing Boat)'), 'Motor'))).toContain(
    'FILTER(Motor|(Motor))',
  );
});

test.each([
  // A list in brackets and names that end in one (PRP-007), with and without a semicolon.
  ['DataCaptionFields=[Si│ze [m],No.];', 'Fee', 'DataCaptionFields=[Fee,No.];'],
  ['DataCaptionFields=[No.,Si│ze [m]]', 'Fee', 'DataCaptionFields=[No.,Fee]'],
  ['DataCaptionFields=[ Si│ze [m]]', 'Fee', 'DataCaptionFields=[ Fee]'],
  ['SourceTableView=[SORTING(Si│ze [m])];', 'Fee', 'SourceTableView=[SORTING(Fee)];'],
  ['SourceTableView=[SORTING(Si│ze [m])]', 'Fee', 'SourceTableView=[SORTING(Fee)]'],
  ['SourceTableView=[WHERE(Si│ze [m]=CONST(1))];', 'Fee', 'SourceTableView=[WHERE(Fee=CONST(1))];'],
  // A name with the word of a condition in it opens none (PRP-002).
  ['SourceTableView=SORTING(Tide Filter (N│et));', 'Fee', 'SourceTableView=SORTING(Fee);'],
  ['SourceTableView=WHERE(Tide Filter (N│et)=CONST(1));', 'Fee', 'SourceTableView=WHERE(Fee=CONST(1));'],
  ['DataCaptionFields=Tide Filter (N│et);', 'Fee', 'DataCaptionFields=Fee;'],
  ['DataCaptionFields=Tide Const (N│et);', 'Fee', 'DataCaptionFields=Fee;'],
  // Members of an option with signs in them (PRP-006, PRP-055).
  [
    'SourceTableView=WHERE(Kind=FILTER(Barge (Old)|=│));',
    'Plain',
    'SourceTableView=WHERE(Kind=FILTER(Barge (Old)|=Plain));',
  ],
  ['SourceTableView=WHERE(Kind=FILTER((Plain)|=│));', 'Plain', 'SourceTableView=WHERE(Kind=FILTER((Plain)|=Plain));'],
  [
    'SourceTableView=WHERE(Kind=FILTER(<>Pla│in&<>Barge (Old)));',
    'Mix & Match',
    'SourceTableView=WHERE(Kind=FILTER(<>Mix & Match&<>Barge (Old)));',
  ],
  [
    'SourceTableView=WHERE(Kind=FILTER(Pla│in&Barge (Old)));',
    'Mix & Match',
    'SourceTableView=WHERE(Kind=FILTER(Mix & Match&Barge (Old)));',
  ],
  [
    'SourceTableView=WHERE(Kind=FILTER(Plain|Mix & M│atch));',
    'Barge (Old)',
    'SourceTableView=WHERE(Kind=FILTER(Plain|Barge (Old)));',
  ],
  [
    'SourceTableView=WHERE(Kind=FILTER(Plain|Barge (O│)));',
    'Barge (Old)',
    'SourceTableView=WHERE(Kind=FILTER(Plain|Barge (Old)));',
  ],
  ['SourceTableView=WHERE(Kind=CONST(Barge (E│xte));', 'Plain', 'SourceTableView=WHERE(Kind=CONST(Plain));'],
  [
    'SourceTableView=WHERE(Kind=FILTER(Plain|Barge (E│xte));',
    'Plain',
    'SourceTableView=WHERE(Kind=FILTER(Plain|Plain));',
  ],
  [
    'SourceTableView=[WHERE(Kind=FILTER(Plain|Barge (O│ld)))]',
    'Plain',
    'SourceTableView=[WHERE(Kind=FILTER(Plain|Plain))]',
  ],
  [
    'SourceTableView=WHERE(Kind=FILTER(│Plain..Barge (Old)));',
    'Mix & Match',
    'SourceTableView=WHERE(Kind=FILTER(Mix & Match..Barge (Old)));',
  ],
])('F-CMP-5: %s and %s', async (value, label, wanted) => {
  const hulls = `OBJECT Table 50024 Hulls\n{\n  FIELDS\n  {\n    { 1   ;   ;No.                 ;Code10         }\n    { 2   ;   ;Size [m]            ;Decimal        }\n    { 3   ;   ;Fee                 ;Decimal        }\n    { 4   ;   ;Kind                ;Option        ;OptionString=Plain,Mix & Match,Barge (Old),Barge (Exte }\n    { 5   ;   ;Tide Filter (Net)   ;Decimal        }\n    { 6   ;   ;Tide Const (Net)    ;Decimal        }\n  }\n}\n`;
  const marked = cranePageWith('').replace('Table50000;\n    ', `Table50024;\n    ${value}`);
  expect(await lastChangeOnAccept(marked + hulls, label)).toBe(`+    ${wanted}`);
});

test('F-CMP-5, PRP-010: in a filter on a field without members nothing replaces the filter', async () => {
  const unfinished = [
    ...['FILTER(│', 'FILTER(>│', 'FILTER(>=│', 'FILTER(>=1│', 'CONST(│'].flatMap((filter) => [
      cranePageWith(`SourceTableView=WHERE(No.=${filter}));`),
      craneTableWith(`Decimal       ;CalcFormula=Lookup(Boat.Name WHERE (No.=${filter})))`),
    ]),
  ];
  for (const marked of unfinished) {
    expect(await labelsAt(marked), marked).toEqual([]);
  }
});

test('F-CMP-5, FMT-031: a name in a list in brackets is replaced as a whole', async () => {
  expect((await lastChangeOnAccept(cranePageWith('DataCaptionFields=[Ol│d Name];'), 'Name'))).toBe(
    '+    DataCaptionFields=[Name];',
  );
  expect((await lastChangeOnAccept(cranePageWith('DataCaptionFields=[No.,Ol│d Name];'), 'Name'))).toBe(
    '+    DataCaptionFields=[No.,Name];',
  );
  // The last property may stand without a semicolon.
  expect((await lastChangeOnAccept(cranePageWith('DataCaptionFields=[Ol│d Name]'), 'Name'))).toBe(
    '+    DataCaptionFields=[Name]',
  );
  expect((await lastChangeOnAccept(cranePageWith('DataCaptionFields=[No.,Ol│d Name]'), 'Name'))).toBe(
    '+    DataCaptionFields=[No.,Name]',
  );
});

test('Q-COR-5: asking in an empty expression leaves the document as it was', async () => {
  const { text, position } = await show(
    cranePageWith('', ';\n                Visible=│;\n                Enabled=Name'),
  );
  const hoverName = () => askAt<Hover>('textDocument/hover', positionOf(text.split('\n'), 'Enabled=Name', 'Name'));
  const askForList = () => askAt('textDocument/completion', position);
  await askForList();
  const first = await hoverName();
  for (let i = 0; i < 3; i++) {
    await askForList();
  }
  expect(first).toMatchObject({ contents: { value: expect.stringContaining('Field 2 of table 50000') } });
  expect(await hoverName()).toEqual(first);
  expect(first.range!.start.character).toBe(24);
});

test('F-CMP-5: no range goes over the end of a line', async () => {
  const all = await itemsAt(
    craneTableWith('Decimal       ;TableRelation=IF (Load=CONST(1)) Boat\n                    │'),
  );
  for (const item of all) {
    const { range } = editOf(item);
    expect(range.start.line).toBe(range.end.line);
  }
  expect(labelsOf(all)).toEqual(['WHERE', 'ELSE']);
});

test('F-CMP-5, FMT-031, PRP-021: names in brackets, members with parentheses, and the column of its own filter', async () => {
  const xmlPortWithSource = (value: string) =>
    `OBJECT XMLport 50022 Crates\n{\n  ELEMENTS\n  {\n    { [{1}];  ;Root                ;Element ;Text     }\n\n    { [{2}];1 ;Boat                ;Element ;Table   ;\n                                                  VariableName=[Hull];\n                                                  SourceTable=Table50000 }\n\n    { [{3}];2 ;No                  ;Element ;Field   ;\n                                                  SourceField=${value} }\n  }\n}\n`;
  expect(await labelsAt(xmlPortWithSource('│'))).toContain('Hull');
  expect(await labelsAt(xmlPortWithSource('Hull::│'))).toContain('Old Name');
  const formulaWithFilter = (value: string) =>
    craneTableWith(
      `Option        ;OptionString=Barge (Old),Motor }\n    { 4   ;   ;Fee                 ;Decimal       ;CalcFormula=Lookup("Crane".Load WHERE (Load=FILTER(${value})))`,
    );
  expect((await changesOnAccept(formulaWithFilter('Barge (O│ld)|Motor'), 'Barge (Old)')).length).toBeLessThan(2); // nothing changes
  expect((await lastChangeOnAccept(formulaWithFilter('│Barge (Old)|Motor'), 'Motor'))).toContain('FILTER(Motor|Motor)');
  const query = `OBJECT Query 50023 Loads\n{\n  ELEMENTS\n  {\n    { 1   ;0   ;DataItem;                   ;\n               DataItemTable=Table50000 }\n\n    { 2   ;1   ;Column  ;Title              ;\n               ColumnFilter=│;\n               DataSource=Name }\n  }\n}\n`;
  expect(await labelsAt(query)).toContain('Title');
});

test('F-CMP-5, PRP-001: an empty expression takes what code takes; only conditions say TRUE and FALSE', async () => {
  const sourceExpression = cranePageWith('').replace('SourceExpr=Name', 'SourceExpr=│');
  const all = await labelsAt(sourceExpression, '=');
  expect(all).toEqual(expect.arrayContaining(['No.', 'Name', 'Rec']));
  expect(all.slice(0, 2)).not.toContain('TRUE');
  const visible = await labelsAt(cranePageWith('', ';\n                Visible=│'), '=');
  expect(visible.slice(0, 2)).toEqual(['TRUE', 'FALSE']);
  expect(visible.filter((label) => label === 'TRUE')).toHaveLength(1);
  expect(visible).toContain('Name');
});
