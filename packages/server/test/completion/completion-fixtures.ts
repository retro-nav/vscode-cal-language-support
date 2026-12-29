// The objects among which the completion tests write. `│` in what they are given is the cursor.

export const TABLES = `OBJECT Table 50000 Boat
{
  FIELDS
  {
    { 1   ;   ;No.                 ;Code10         }
    { 2   ;   ;Name                ;Text30         }
    { 3   ;   ;Kind                ;Option        ;OptionString=[ ,Motor,Sailing Boat,End] }
    { 4   ;   ;To                  ;Date           }
    { 5   ;   ;Old Name            ;Text30        ;ObsoleteState=Pending }
  }
  CODE
  {
    PROCEDURE Repaint@1(Colour@1000 : Code[10];Times@1001 : Integer);
    BEGIN
    END;

    LOCAL PROCEDURE Hidden@2();
    BEGIN
    END;

    BEGIN
    END.
  }
}
OBJECT Table 50001 Harbour Master
{
  FIELDS
  {
    { 1   ;   ;Code                ;Code10         }
  }
}
OBJECT Table 50300 Länder Region
{
}
OBJECT Table 50301 Quay
{
  FIELDS
  {
    { 1   ;   ;Code                ;Code10         }
  }
  CODE
  {
    PROCEDURE FindFirst@1(Name@1000 : Text);
    BEGIN
    END;

    PROCEDURE SetRange@2(From@1000 : Integer;Till@1001 : Integer;Step@1002 : Integer;Last@1003 : Integer);
    BEGIN
    END;

    BEGIN
    END.
  }
}
OBJECT Codeunit 50002 Boat-Post
{
  CODE
  {
    LOCAL PROCEDURE Secret@3();
    BEGIN
    END;

    PROCEDURE Sample@2(SampleText@1000 : Text;VAR Lines@1003 : Integer;Codepage@1001 : Integer) : Boolean;
    BEGIN
    END;

    [Integration(TRUE)]
    LOCAL PROCEDURE OnAfterPost@1(VAR Boat@1000 : Record 50000;"To Date"@1001 : Date);
    BEGIN
    END;

    BEGIN
    END.
  }
}
OBJECT Page 50010 Boat Card
{
  PROPERTIES
  {
    SourceTable=Table50000;
  }
}
`;

/** So many that no list shows them all. */
export const MANY_TABLES = Array.from(
  { length: 5000 },
  (_, i) => `OBJECT Table ${60000 + i} Thing ${i}\r\n{\r\n}\r\n`,
).join('');

/** A codeunit with `line` in one of its functions; what stands behind the line is not finished either. */
export const yardWith = (line: string, lineOfOnRun = '') => `OBJECT Codeunit 50020 Yard
{
  PROPERTIES
  {
    TableNo=50000;
    OnRun=VAR
            Speed@1000 : Integer;
          BEGIN
            ${lineOfOnRun}
          END;

  }
  CODE
  {
    VAR
      Name@1 : Text;
      Total@2 : Decimal;
      Text001@3 : TextConst '@@@=%1 = customer name, %2 = the date;DEU=%1 fehlt am %2;ENU=%1 is missing on %2';
      Text002@4 : TextConst 'ENU=Done.';
      Post@5 : Codeunit 50002;

    PROCEDURE Launch@1(VAR Boat@1000 : Record 50000;Depth@1001 : Integer) : Boolean;
    VAR
      Ghost@1002 : Record 50099;
      Boats@1003 : ARRAY [3] OF Record 50000;
    BEGIN
      IF Depth > 1 THEN BEGIN
        Total += 1
        ${line}
      Total := 2;
    END;

    LOCAL PROCEDURE Other@2(Elsewhere@1000 : Integer);
    BEGIN
    END;

    BEGIN
    END.
  }
}
`;

/** The codeunit, with another text in the place of one of its declarations. */
export const yardWithout = (declaration: string, replacement: string) => yardWith('').replace(declaration, replacement);

/** A table whose third field has this type and these properties. */
export const craneTableWith = (field: string, properties = '') => `OBJECT Table 50020 Crane
{
  PROPERTIES
  {
    ${properties}
  }
  FIELDS
  {
    { 1   ;   ;No.                 ;Code10         }
    { 2   ;   ;Boat No.            ;Code10         }
    { 3   ;   ;Load                ;${field} }
  }
  KEYS
  {
    {    ;No.                                     ;Clustered=Yes }
  }
}
`;

/** A page of boats with this property, and these ones on its only field. */
export const cranePageWith = (property: string, fieldProperties = '') => `OBJECT Page 50021 Crane List
{
  PROPERTIES
  {
    SourceTable=Table50000;
    ${property}
  }
  CONTROLS
  {
    { 1   ;0   ;Container ;
                ContainerType=ContentArea }
    { 2   ;1   ;Field     ;
                SourceExpr=Name${fieldProperties} }
  }
}
`;
