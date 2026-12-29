// Renaming (specs/004-checking.md: D7, D8; F-REF-1, FMT-060).
import { type Edit, Lines, applyEdits } from '@cal/core';
import { expect, test } from 'vitest';
import type { Location, PrepareRenameResult, TextDocumentEdit, WorkspaceEdit } from 'vscode-languageserver/node';
import { connectEditor, fileNameOf, initialize, openDocument, withCrLf } from '../editor.ts';
import { atPlace, closeFile, editor, openFile, uriOf } from './uses-editor.ts';
import { FILES, codeSection, contentOf, marksIn, placeOf } from './uses-fixtures.ts';

const requestRename = (place: string, newName: string) =>
  editor.sendRequest<WorkspaceEdit>('textDocument/rename', { ...atPlace(place), newName });

/** The files as they are after a rename. */
async function renamed(place: string, newName: string, contents = contentOf): Promise<Map<string, string>> {
  const { documentChanges = [] } = await requestRename(place, newName);
  return new Map(
    (documentChanges as TextDocumentEdit[]).map(({ textDocument, edits }) => {
      const name = fileNameOf(textDocument.uri);
      const text = contents(name);
      const lines = new Lines(text);
      const changes = edits.map((edit): Edit => {
        const { range, newText } = edit as { range: Location['range']; newText: string };
        const offset = ({ line, character }: Location['range']['start']) => lines.start(line) + character;
        return { start: offset(range.start), end: offset(range.end), text: newText };
      });
      return [name, applyEdits(text, changes.toReversed())];
    }),
  );
}
function changedLines(before: string, after: string): string[] {
  const old = before.split('\r\n');
  const now = after.split('\r\n');
  expect(now.length).toBe(old.length);
  return now.filter((line, i) => line !== old[i]);
}
const FIELD = marksIn('boat.txt', '»')[0];

test('D7, F-REF-1, FMT-041, PRP-002, PRP-003: a field is renamed in each kind of place, with quotes where they are needed', async () => {
  await openFile('boat.txt');
  const files = await renamed(FIELD, 'Full Name');
  expect([...files.keys()].sort()).toEqual(['boat.txt', 'code.txt', 'harbour.txt', 'page.txt']);
  const changes = (name: string) => changedLines(contentOf(name), files.get(name)!).map((line) => line.trim());
  expect(changes('boat.txt')).toEqual([
    'DataCaptionFields=No.,Full Name;',
    '{ 2   ;   ;Full Name           ;Text30        ;OnValidate=BEGIN',
    '"Full Name" := UPPERCASE("Full Name");',
    '{ 3   ;   ;Twin                ;Code10        ;TableRelation=Boat.No. WHERE (Full Name=FIELD(Full Name)) }',
    '{    ;Full Name                                }',
    '{ 1   ;DropDown            ;No.,Full Name                            }',
    'Rec."Full Name" := Name;',
    'SETRANGE("Full Name",Name);',
  ]);
  expect(changes('harbour.txt')).toEqual(['CalcFormula=Lookup(Boat."Full Name" WHERE (No.=FIELD(Name))) }']);
  expect(changes('page.txt')).toEqual([
    'SourceTableView=SORTING(Full Name);',
    'SourceExpr="Full Name" }',
    'SubPageLink=Full Name=FIELD(Full Name);',
  ]);
  expect(changes('code.txt')).toEqual([
    `"Full Name" := '';`,
    'Boats[1]."Full Name" := Name;',
    'Name := Boats[2]."Full Name";',
    '[EventSubscriber(Table,50000,OnAfterValidateEvent,"Full Name",Skip,Skip)]',
  ]);
  await closeFile('boat.txt');
});

/** Opens every file as it is after the rename. */
async function openRenamed(files: Map<string, string>): Promise<(name: string) => string> {
  const now = (name: string) => files.get(name) ?? contentOf(name);
  for (const name of Object.keys(FILES)) {
    await openDocument(editor, uriOf(name), now(name));
  }
  return now;
}
async function closeAll() {
  for (const name of Object.keys(FILES)) {
    await closeFile(name);
  }
}

test('D7: after a rename there are as many uses as before', async () => {
  await openFile('boat.txt');
  const files = await renamed(FIELD, 'No. of Masts');
  await closeFile('boat.txt');
  await openRenamed(files);
  const uses = await editor.sendRequest<Location[]>('textDocument/references', {
    ...atPlace(FIELD),
    context: { includeDeclaration: false },
  });
  expect(uses.length).toBe(19);
  // The global variable `Name` of codeunit 50020 might come first (OQ-14).
  expect(await refusal(FIELD, 'Name')).toContain('in code.txt, line 7 could mean something else');
  await closeAll();
});

test.each(['Identification of Boat', 'Mast', 'A+B (%)'])(
  'FMT-060: to %s and back gives the same bytes',
  async (name) => {
    const place = placeOf('boat.txt', ';No.', 'No.');
    await openFile('boat.txt');
    const files = await renamed(place, name);
    await closeFile('boat.txt');
    expect(files.size).toBe(2);
    const now = await openRenamed(files);
    const back = await renamed(place, 'No.', now);
    for (const file of files.keys()) {
      expect(back.get(file), file).toBe(contentOf(file));
    }
    await closeAll();
  },
);

test('F-REF-1: a function with its subscribers; the function of the same name in another object stays', async () => {
  await openFile('boat.txt');
  const files = await renamed(placeOf('boat.txt', 'PROCEDURE OnSink', 'OnSink'), 'OnBeforeSink');
  expect(changedLines(contentOf('code.txt'), files.get('code.txt')!)).toEqual([
    '    [EventSubscriber(Table,50000,OnBeforeSink)]',
    '    [EventSubscriber(Table,50000,OnBeforeSink)]',
  ]);
  const others = await renamed(placeOf('boat.txt', 'PROCEDURE Rename', 'Rename'), 'Change');
  expect(changedLines(contentOf('code.txt'), others.get('code.txt')!).map((line) => line.trim())).toEqual([
    "Change('x');",
    'Boats[1].Change(Name);',
  ]);
  await closeFile('boat.txt');
});

test('F-REF-1: a parameter changes in its function only', async () => {
  await openFile('boat.txt');
  const files = await renamed(placeOf('boat.txt', 'PROCEDURE Rename', 'Name@'), 'New Name');
  expect([...files.keys()]).toEqual(['boat.txt']);
  expect(changedLines(contentOf('boat.txt'), files.get('boat.txt')!).map((line) => line.trim())).toEqual([
    'PROCEDURE Rename@1("New Name"@1000 : Text);',
    'Rec.Name := "New Name";',
    'SETRANGE(Name,"New Name");',
  ]);
  await closeFile('boat.txt');
});

const refusal = (place: string, newName: string) =>
  requestRename(place, newName).then(
    (edit) => (edit ? 'renamed' : 'no name here'),
    ({ message }: Error) => message,
  );

test('D8, LEX-004, SEM-004: a name that is taken, too long or impossible is refused, with the reason', async () => {
  await openFile('boat.txt');
  const parameter = placeOf('boat.txt', 'PROCEDURE Rename', 'Name@');
  expect(await refusal(FIELD, 'twin')).toBe("Table 50000 already has 'twin'.");
  expect(await refusal(FIELD, 'x'.repeat(31))).toContain('31 characters. At most 30');
  expect(await refusal(parameter, 'x'.repeat(129))).toContain('129 characters. At most 128');
  expect(await refusal(parameter, 'x'.repeat(128))).toBe('renamed');
  expect(await refusal(FIELD, ' ')).toContain('at least one');
  expect(await refusal(FIELD, 'a"b')).toContain('quotation mark');
  expect(await refusal(FIELD, 'a;b')).toContain('could mean something else');
  await closeFile('boat.txt');
});

test('D8, RES-001: a name that a local variable would hide, or that would hide another, is refused', async () => {
  const table = withCrLf(`OBJECT Table 50000 Boat
{
  FIELDS
  {
    { 1   ;   ;Name                ;Text30         }
  }
${codeSection(`    PROCEDURE Paint@1(Colour@1000 : Text);
    VAR
      Total@1001 : Integer;
      Sum@1002 : Integer;
    BEGIN
      Name := Colour;
      Total := Sum;
    END;

`)}`);
  await openDocument(editor, uriOf('boat.txt'), table);
  const at = (line: number, character: number) => `boat.txt ${line}:${character}`;
  const fieldLine = 4;
  expect(await refusal(at(fieldLine, 15), 'Colour')).toContain("With the name 'Colour', Name in boat.txt");
  expect(await refusal(at(10, 6), 'Sum')).toContain("'Sum' is already declared in the same place");
  expect(await refusal(at(10, 6), 'Name')).toContain('could mean something else');
  expect(await refusal(at(10, 6), 'Number of Boats')).toBe('renamed');
  await closeFile('boat.txt');
});

test('F-REF-1: what cannot be renamed says so before anybody types a name', async () => {
  await openFile('boat.txt');
  await openFile('code.txt');
  const prepare = (place: string) =>
    editor
      .sendRequest<PrepareRenameResult>('textDocument/prepareRename', atPlace(place))
      .catch(({ message }: Error) => message);
  expect(await prepare(FIELD)).toMatchObject({ placeholder: 'Name' });
  expect(await prepare(placeOf('boat.txt', 'UPPERCASE', 'UPPERCASE'))).toContain('a function of the platform');
  expect(await prepare(placeOf('boat.txt', 'OBJECT Table', 'Boat'))).toContain('an object');
  expect(await prepare(placeOf('code.txt', 'A@3(VAR Rec', 'Rec'))).toContain('same name for the parameter');
  await closeFile('boat.txt');
  await closeFile('code.txt');
});

test('RES-021, F-REF-1: whoever can show a preview gets one, which says what cannot be found', async () => {
  const other = connectEditor();
  other.listen();
  await initialize(other, [], { workspace: { workspaceEdit: { changeAnnotationSupport: {} } } });
  const parameter = { textDocument: { uri: 'untitled:one' }, position: { line: 4, character: 19 } };
  const text = withCrLf(`OBJECT Codeunit 50099 One
{
${codeSection('    PROCEDURE Go@1(Speed@1000 : Integer);\n    BEGIN\n      Speed := 1;\n    END;\n\n')}`);
  await openDocument(other, 'untitled:one', text);
  const edit = await other.sendRequest<WorkspaceEdit>('textDocument/rename', { ...parameter, newName: 'Knots' });
  expect(edit.changeAnnotations).toEqual({
    rename: {
      label: "Rename 'Speed' to 'Knots'",
      description: 'Names inside texts, as in SETVIEW or a RecordRef, are not found.',
      needsConfirmation: true,
    },
  });
  const [{ edits }] = edit.documentChanges as TextDocumentEdit[];
  expect(edits.map((change) => 'annotationId' in change && change.annotationId)).toEqual(['rename', 'rename']);
  other.dispose();
});

/** Two objects of one test, open beside the files on the disk. */
async function withObjects(objects: Record<string, string>, work: () => Promise<void>) {
  for (const [name, text] of Object.entries(objects)) {
    await openDocument(editor, uriOf(name), withCrLf(text));
  }
  try {
    await work();
  } finally {
    for (const name of Object.keys(objects)) {
      await closeFile(name);
    }
  }
}
const CARGO = `OBJECT Table 50060 Cargo
{
  FIELDS
  {
    { 1   ;   ;Amount              ;Decimal        }
  }
${codeSection()}`;
const AMOUNT = 'cargo.txt 4:15';
const loader = (...statements: string[]) => `OBJECT Codeunit 50061 Loader
{
${codeSection(`    PROCEDURE Load@1();
    VAR
      C@1000 : Record 50060;
    BEGIN
${statements.map((statement) => `      ${statement}\n`).join('')}    END;

`)}`;

test('RES-020, PRP-001: the field that indents a list is renamed too', async () => {
  const page = `OBJECT Page 50062 Cargo List
{
  PROPERTIES
  {
    SourceTable=Table50060;
  }
  CONTROLS
  {
    { 1   ;1   ;Group     ;
                IndentationColumnName=Amount;
                GroupType=Repeater }
  }
${codeSection()}`;
  await withObjects({ 'cargo.txt': CARGO, 'list.txt': page }, async () => {
    const files = await renamed(AMOUNT, 'Net Amount', (name) => withCrLf(name === 'list.txt' ? page : CARGO));
    expect(files.get('list.txt')).toBe(withCrLf(page.replace('=Amount', '="Net Amount"')));
  });
});

test('OBJ-053: a field after which a query calls a column is not renamed, because its readers would lose the column', async () => {
  const query = (name: string) => `OBJECT Query 50063 Cargo Sum
{
  ELEMENTS
  {
    { 1   ;    ;DataItem;                    ;
               DataItemTable=Table50060 }
    { 2   ;1   ;Column  ;${name.padEnd(20)};
               DataSource=Amount;
               MethodType=Totals;
               Method=Sum }
  }
${codeSection()}`;
  await withObjects({ 'cargo.txt': CARGO, 'sum.txt': query('') }, async () => {
    expect(await refusal(AMOUNT, 'Total')).toBe(
      "Query 50063 calls its column 'Sum_Amount' after this field, and would call it 'Sum_Total'. Give the column a name of its own first.",
    );
  });
  await withObjects({ 'cargo.txt': CARGO, 'sum.txt': query('Amounts') }, async () => {
    expect(await refusal(AMOUNT, 'Total')).toBe('renamed');
  });
});

test('Q-COR-6: a use that a syntax error may hide is not left behind silently', async () => {
  const broken = loader('IF TRUE THEN', '  C.Amount := 1;', 'END;', 'C.Amount := 2;');
  await withObjects({ 'cargo.txt': CARGO, 'broken.txt': broken }, async () => {
    expect(await refusal(AMOUNT, 'Total')).toBe('broken.txt uses this name and has syntax errors. Correct them first.');
    expect(await refusal('broken.txt 6:6', 'Freight')).toContain('has syntax errors');
  });
  const elsewhere = loader('C.Amount := 1;').replace(
    '    BEGIN\n    END.',
    '    PROCEDURE Bad@2();\n    BEGIN\n      x := ;\n    END;\n\n    BEGIN\n    END.',
  );
  await withObjects({ 'cargo.txt': CARGO, 'broken.txt': elsewhere }, async () => {
    expect(await refusal('broken.txt 6:6', 'Freight')).toBe('renamed');
    expect(await refusal(AMOUNT, 'Total')).toContain('has syntax errors');
  });
});

test('RES-015, SEM-004: a global variable does not get the name of a data item or an element', async () => {
  const variable =
    '    VAR\n      Total@1000 : Integer;\n\n    PROCEDURE Go@1();\n    BEGIN\n      Total := 1;\n    END;\n\n';
  const report = `OBJECT Report 50064 Cargo
{
  DATASET
  {
    { 1   ;    ;DataItem;Freight             ;
               DataItemTable=Table50060 }
  }
${codeSection(variable)}`;
  const port = `OBJECT XMLport 50065 Cargo
{
  ELEMENTS
  {
    { [{00000000-0000-0000-0000-000000000001}];  ;Root                ;Element ;Text    ;
                                                  VariableName=Freight }
  }
${codeSection(variable)}`;
  await withObjects({ 'cargo.txt': CARGO, 'report.txt': report, 'port.txt': port }, async () => {
    expect(await refusal('report.txt 10:6', 'freight')).toBe("'freight' is already declared in this object.");
    expect(await refusal('port.txt 10:6', 'Freight')).toBe("'Freight' is already declared in this object.");
    expect(await refusal('port.txt 10:6', 'Sum')).toBe('renamed');
  });
});

test('OQ-24, DCL-001: a function and a global variable of one object do not get the same name', async () => {
  const taken = /already the name of a function or variable/;
  await openFile('code.txt');
  await expect(requestRename(placeOf('code.txt', 'Go@1', 'Go'), 'Boats')).rejects.toThrow(taken);
  await expect(requestRename(placeOf('code.txt', 'Boats@3', 'Boats'), 'Go')).rejects.toThrow(taken);
  await closeFile('code.txt');
});
