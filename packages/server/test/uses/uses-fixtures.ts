// The objects among which uses, subscribers and calls are looked for.
import type { Position } from 'vscode-languageserver/node';
import { lineWith, withCrLf } from '../editor.ts';

/** The code section of an object, and the end of the object. */
export const codeSection = (code = '') => `  CODE\n  {\n${code}    BEGIN\n    END.\n  }\n}\n`;
/** `«` stands before every use of the field `Name` of table Boat; `»` before its declaration. Nothing else in these files may be found. */
export const FILES: Record<string, string> = {
  'boat.txt': `OBJECT Table 50000 Boat
{
  PROPERTIES
  {
    DataCaptionFields=No.,«Name;
  }
  FIELDS
  {
    { 1   ;   ;No.                 ;Code10         }
    { 2   ;   ;»Name                ;Text30        ;OnValidate=BEGIN
                                                                «Name := UPPERCASE(«Name);
                                                              END;
                                                               }
    { 3   ;   ;Twin                ;Code10        ;TableRelation=Boat.No. WHERE («Name=FIELD(«Name)) }
  }
  KEYS
  {
    {    ;No.                                     ;Clustered=Yes }
    {    ;«Name                                     }
  }
  FIELDGROUPS
  {
    { 1   ;DropDown            ;No.,«Name                                 }
  }
${codeSection(`    PROCEDURE Rename@1(Name@1000 : Text);
    BEGIN
      Rec.«Name := Name;
      SETRANGE(«Name,Name);
    END;

    [Integration]
    LOCAL PROCEDURE OnSink@2();
    BEGIN
    END;

`)}`,
  'harbour.txt': `OBJECT Table 50001 Harbour
{
  FIELDS
  {
    { 1   ;   ;Name                ;Text30         }
    { 2   ;   ;First               ;Text30        ;FieldClass=FlowField;
                                                   CalcFormula=Lookup(Boat.«Name WHERE (No.=FIELD(Name))) }
    { 3   ;   ;Second              ;Text30        ;TableRelation=IF (Name=CONST(x)) Harbour.Name ELSE Boat.«Field2 }
  }
${codeSection()}`,
  'page.txt': `OBJECT Page 50010 Boats
{
  PROPERTIES
  {
    SourceTable=Table50000;
    SourceTableView=SORTING(«Name);
  }
  CONTROLS
  {
    { 1   ;0   ;Container ;
                ContainerType=ContentArea }
    { 2   ;1   ;Field     ;
                Name=Name;
                SourceExpr=«Name }
    { 3   ;1   ;Part      ;
                Name=Lines;
                SubPageLink=«Name=FIELD(«Name);
                PagePartID=Page50010 }
  }
${codeSection(`    PROCEDURE Show@1();
    BEGIN
      CurrPage.Lines.PAGE.UPDATE;
    END;

`)}`,
  'code.txt': `OBJECT Codeunit 50020 Fleet
{
  PROPERTIES
  {
    TableNo=50000;
    OnRun=BEGIN
            «Name := '';
            Rename('x');
          END;

  }
${codeSection(`    VAR
      Name@1 : Text;
      Harbour@2 : Record 50001;
      Boats@3 : ARRAY [2] OF Record 50000;

    PROCEDURE Go@1();
    BEGIN
      Name := Harbour.Name;
      Boats[1].«"Name" := Name;
      WITH Harbour DO
        Name := Boats[2].«Name;
      Boats[1].Rename(Name);
    END;

    PROCEDURE Rename@2(Name@1000 : Text);
    BEGIN
      Rename('Name');
    END;

    [EventSubscriber(Table,50000,OnAfterValidateEvent,«Name,Skip,Skip)]
    LOCAL PROCEDURE A@3(VAR Rec@1000 : Record 50000);
    BEGIN
    END;

    [EventSubscriber(Table,50000,OnSink)]
    LOCAL PROCEDURE B@4();
    BEGIN
    END;

    [EventSubscriber(Table,50000,OnSink)]
    LOCAL PROCEDURE C@5();
    BEGIN
    END;

`)}`,
};
/** `¤` stands before each use of the column `Fee`. */
const REPORT = `OBJECT Report 50030 Fees
{
  DATASET
  {
    { 1   ;    ;DataItem;                    ;
               DataItemTable=Table2000000026 }
    { 2   ;1   ;Column  ;Fee                 ;
               IncludeCaption=Yes;
               SourceExpr=Number }
  }
  LABELS
  {
    { 1   ;Title               ;CaptionML=ENU=Fees }
  }
${codeSection().slice(0, -2)}  RDLDATA
  {
    <Report>
      <Field Name="¤Fee"><DataField>¤Fee</DataField></Field>
      <Value>=Fields!¤Fee.Value + Parameters!¤FeeCaption.Value + Parameters!Title.Value</Value>
    </Report>
    END_OF_RDLDATA
  }
}
`;
FILES['report.txt'] = REPORT;
FILES['pages.txt'] = `OBJECT Page 50040 Docks
{
  PROPERTIES
  {
    SourceTable=Table50005;
    OnOpenPage=BEGIN
                 DELETEALL;
               END;
  }
${codeSection()}`;
FILES['drafts.txt'] = `OBJECT Page 50042 Drafts
{
  PROPERTIES
  {
    SourceTable=Table50005;
    SourceTableTemporary=Yes;
    OnOpenPage=BEGIN
                 COUNT;
               END;
  }
${codeSection()}`;
FILES['yards.txt'] = `OBJECT Codeunit 50041 Yard
{
  PROPERTIES
  {
    TableNo=50005;
    OnRun=BEGIN
            GET;
          END;
  }
${codeSection(`    PROCEDURE Build@1();
    VAR
      Plan@1 : TEMPORARY Record 50005;
      Boats@2 : ARRAY [2] OF Record 50005;
      Harbour@3 : Record 50001;
    BEGIN
      Plan.INSERT(TRUE);
      Harbour.INSERT;
      WITH Boats[1] DO
        MODIFY;
      IF Boats[2].FINDSET THEN
        Plan.RESET;
    END;

`)}`;
FILES['jetty.txt'] = `OBJECT Table 50005 Jetty
{
  FIELDS
  {
    { 1   ;   ;No.                 ;Code10         }
  }
${codeSection()}`;

export const withoutMarks = (marked: string) => marked.replace(/[«»¤]/g, '');
/** The text of one of the files, as it stands on the disk. */
export const contentOf = (name: string) => withCrLf(withoutMarks(FILES[name]));

/** The places of a mark in a file, as `file line:character`. */
export const marksIn = (name: string, mark: string) =>
  FILES[name]
    .split('\n')
    .flatMap((row, line) =>
      [...row.matchAll(new RegExp(mark, 'g'))].map(
        (match) => `${name} ${line}:${withoutMarks(row.slice(0, match.index)).length}`,
      ),
    );
export const marksInAllFiles = (mark: string) =>
  Object.keys(FILES)
    .flatMap((name) => marksIn(name, mark))
    .sort();

/** The place of `word` in the first line that holds `lineText`, not before that text. */
export function placeOf(name: string, lineText: string, word: string): string {
  const lines = withoutMarks(FILES[name]).split('\n');
  const line = lineWith(lines, lineText);
  return `${name} ${line}:${lines[line].indexOf(word, lines[line].indexOf(lineText))}`;
}

/** The position in a place that is written as `file line:character`. */
export function positionOfPlace(place: string): Position {
  const [, line, character] = /(\d+):(\d+)$/.exec(place)!;
  return { line: Number(line), character: Number(character) };
}

/** Table 50000 with the function `Go`, which `callerOfGo` calls. */
export const TABLE_WITH_GO = withCrLf(
  `OBJECT Table 50000 T\n{\n${codeSection('    PROCEDURE Go@1();\n    BEGIN\n    END;\n\n')}`,
);
export const callerOfGo = (id: number, statements: string) =>
  withCrLf(
    `OBJECT Codeunit ${id} C${id}\n{\n${codeSection(`    PROCEDURE P@1();\n    VAR\n      T@1 : Record 50000;\n    BEGIN\n${statements}    END;\n\n`)}`,
  );
