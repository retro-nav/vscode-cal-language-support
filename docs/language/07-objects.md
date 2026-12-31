# 07 Objects

*Came here from a message in VS Code? [Which errors there are, and how to switch one off](../features.md#errors).*

Which property is allowed on which element is data: [`property-matrix.json`](../../catalog/property-matrix.json). Trigger signatures: [`triggers.json`](../../catalog/triggers.json).

## Implicit variables

**OBJ-001** `[MS]` ([system-defined variables](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/system-defined-variables))

| Name | Where | Type |
| --- | --- | --- |
| `Rec` | table code; pages with `SourceTable`; codeunits with `TableNo` (in `OnRun`); reports whose request page has `SourceTable` (OBJ-036) | record of that table |
| `xRec` | table and page triggers | the record before the change |
| `CurrPage` | pages and request pages | the page |
| `CurrReport` | reports | the report |
| `currXMLport` | XMLports | the XMLport |
| `CurrFieldNo` | tables | `Integer` |
| `RequestOptionsPage` | reports, XMLports | the request page |

**OBJ-002** `[CORPUS]` `Rec` is also an implicit `WITH`: in table and page code, `INSERT` means `Rec.INSERT` and `Name` means `Rec.Name`.

**OBJ-003** `[PRODUCT]` In a codeunit, `Rec` is a parameter of `OnRun` and nothing more. No other function of the 408 codeunits with `TableNo` can see it, and field names without a record mean nothing there. Offering `Rec` in the whole codeunit is a mistake that looks helpful.

## Table

- **OBJ-010** `[MS]` Triggers: `OnInsert`, `OnModify`, `OnDelete`, `OnRename`; per field `OnValidate` and `OnLookup`.
- **OBJ-011** `[MS]` The first key is the primary key. Up to 40 keys, 16 fields per key, 20 `SumIndexFields`, 500 fields.
- **OBJ-012** `[MS]` `FieldClass`: `Normal` is stored. `FlowField` is computed by `CalcFormula`, and is 0 until `CALCFIELDS`, `SETAUTOCALCFIELDS` or display on a page. `FlowFilter` holds only filters and is not stored.
- **OBJ-013** `[CORPUS]` Field groups: `DropDown` (lookup columns, from practice) and `Brick` ([tile view](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/how-to--display-data-as-bricks) `[MS]`). `[PRODUCT]` Other names exist: of 228 groups in CRONUS, 151 are called `DropDown`, 76 `Brick` and one `Description`.
- **OBJ-014** `[MS]` `ObsoleteState` `Pending` or `Removed`, with `ObsoleteReason`, marks tables, fields and keys: drives the *deprecated* tag.
- **OBJ-016** `[PRODUCT]` **Triggers also run on temporary records.** `INSERT(TRUE)`, `MODIFY(TRUE)` and `DELETE(TRUE)` run table code whether or not the record is temporary; only the storage differs. CRONUS depends on it: it inserts temporary dimension entries with `TRUE`, `OnInsert` fills in the value's number, and the next function stops with an error without that number.
- **OBJ-018** `[MS]` Tables whose [`TableType`](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/tabletype-property) is not `Normal` belong to another system and have a connection of their own; linked tables with [`LinkedInTransaction=No`](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/linkedintransaction-property) are not under NAV's transaction control. Nothing is claimed about transactions for either.
- **OBJ-017** `[MS]` `AutoIncrement` gives no numbers in temporary tables. The code must set them, as CRONUS does.
- **OBJ-015** `[PRODUCT]` 104 virtual and system tables (`Field`, `AllObj`, `Integer`, `Date`, `User` …, ids 2,000,000,000+) belong to the platform and are normally missing from exports. Their fields are in [`system-tables.json`](../../catalog/system-tables.json); without them, references to them look broken. A *virtual* table has no stored rows.

## Page

- **OBJ-020** `[MS]` Control tree: `Container` → `Group` → `Field` or `Part`. Action tree: `ActionContainer` → `ActionGroup` → `Action` or `Separator`.
- **OBJ-021** `[MS]` `SourceExpr` is an expression over `Rec`, globals and functions. A control may have a `Name`, and is reached as `CurrPage.Name`; a part's page is `CurrPage.Part.PAGE` (from practice).
- **OBJ-022** `[MS]` Dynamic properties (`Visible`, `Editable`, `Enabled`, `StyleExpr`, `HideValue`) take a Boolean expression. A global used there is marked `INDATASET`.
- **OBJ-023** `[MS]` `SourceTableTemporary=Yes` makes `Rec` temporary. `Temporary=Yes` does the same for the record of a report's data item and of an XMLport's table element.

## Report

- **OBJ-030** `[CORPUS]` `DATASET` is a tree of `DataItem`s with `Column`s. Each data item declares a **global record variable**, named by its name column or, if blank, by its table's name.
- **OBJ-031** `[MS]` Triggers per data item: `OnPreDataItem`, `OnAfterGetRecord`, `OnPostDataItem`; per report: `OnInitReport`, `OnPreReport`, `OnPostReport`.
- **OBJ-032** `[PRODUCT]` In a data item's trigger, names without a record belong to that data item. When an enclosing data item has the same field, the inner one wins every time. No report uses a field of an *enclosing* data item without naming it, so do not bind to one; say what the name could mean.
- **OBJ-034** `[PRODUCT]` The RDL layout refers back to the dataset: `Fields!Name` is a field of the dataset, `Parameters!Name` a label. In the 627 CRONUS reports all 31,630 `Fields!` are the exact name of a column (27,473) or of a second field that the platform adds (4,157), and all 1,525 `Parameters!` that of a label or of an included caption. The platform adds names that no section declares: a column `Name` with `IncludeCaption=Yes` also gives `Parameters!NameCaption`, and each of the 3,362 `Decimal` columns has a second field `NameFormat`, but none of the 744 `Integer` columns. `<DataField>` and `<Field Name=…>` name columns too, `<ReportParameter Name=…>` a label or an included caption; 19 of 22,528 `<DataField>` name nothing that exists, so one that is not found is no error. Column names are therefore used outside C/AL: a rename that ignores the layout breaks the report.
- **OBJ-035** `[PRODUCT]` An RDL layout can contain Visual Basic in a `Code` element, written from column 1. Fold and indent by XML element, never by indentation.
- **OBJ-033** `[MS]` `REQUESTPAGE` is a page inside the report, with its own controls and triggers but the report's globals.
- **OBJ-036** `[PRODUCT]` A request page can have a `SourceTable`. Its record is then `Rec` in the whole report. In the request page and in every function of the report, names without a record mean its fields. In the triggers of a data item they mean the data item: `COPY(Rec)` copies the one into the other. `[OPEN]` [OQ-22](open-questions.md) Whether a field that only `Rec` has can be named alone there is not known, so it is unknown. Three CRONUS reports do this (742, 7314, 8621).

## XMLport

- **OBJ-040** `[CORPUS]` `ELEMENTS` is a tree of `Element`/`Attribute` nodes with a source type: `Table` declares a record variable (`VariableName`, else the table name), `Text` declares a text variable, `Field` binds `SourceField=Table::Field`.
- **OBJ-041** `[MS]` Import and export have separate triggers (FMT-033).

## Query

- **OBJ-050** `[MS]` Data items, columns and filters. Columns are members of a query variable: `Q.OPEN; WHILE Q.READ DO x := Q.ColumnName;`.
- **OBJ-051** `[MS]` The only trigger is `OnBeforeOpen`, and it may use local variables only. Queries are read-only.
- **OBJ-052** `[PRODUCT]` Inside a query, its columns and functions need no name in front of them: `SETRANGE(User_ID,USERID)` in `OnBeforeOpen` filters the query itself.
- **OBJ-053** `[MS]` `DataSource` names a field of the table of the data item around the column. `[PRODUCT]` A column without a name of its own is called after that field, with `_` for every run of other characters and none at the end: `Sales (LCY)` gives `Sales_LCY`, and with the method `Sum` it gives `Sum_Sales_LCY`. A data item is named after its table in the same way: `Country_Region`. The method `Count` needs no field, and its column is called `Count_`.

## Codeunit

- **OBJ-060** `[MS]` Entry point `OnRun`; with `TableNo` (a bare id: `TableNo=36`), it receives `Rec` by reference: `CODEUNIT.RUN(80,SalesHeader)`.
- **OBJ-061** `[MS]` `Subtype`: `Normal`, `Test`, `TestRunner`, `Upgrade` `[PRODUCT]` (`Install` is AL only). `SingleInstance=Yes` keeps one instance per session.

### Test code

- **OBJ-062** `[MS]` A `[Test]` function has no parameters and no return value; one that passes simply returns. Every handler named in `HandlerFunctions` must be called, or the test fails. ([HandlerFunctions](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/handlerfunctions-property))
- **OBJ-063** `[MS]` `TransactionModel` belongs to a test function, `TestIsolation` to the runner. Under `AutoRollback`, a `COMMIT` anywhere in the called code fails. ([TransactionModel](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/transactionmodel-property))
- **OBJ-064** Test code is more than `Subtype=Test`: libraries and helpers are ordinary codeunits. Reliable signs are the subtype (`Test`, `TestRunner`), Microsoft's test toolkit range 130000–139999, and the tag `Test` in `Version List`, compared as a whole tag without regard to case. `[CORPUS]` All 31 test codeunits have `Subtype=Test`, 27 of them the tag and 19 a number in the range; none of the other 94 objects has any of the three. A name proves nothing: a *document library* is a product feature, and codeunit `Test Report-Print` prints test reports. Projects must be able to add their own ranges and tags.
- **OBJ-065** Rolling back a test restores the database only. `WORKDATE`, `SingleInstance` codeunits, files and web calls keep their state.
- **OBJ-066** Behaviour that is normal in test code and suspicious elsewhere: `COMMIT` in a loop, `DELETEALL` without a filter, untranslated texts, `CONFIRM` without `GUIALLOWED`, ignored `GET` results, bare object numbers.

## MenuSuite

- **OBJ-071** MenuSuites are **layers**. All of them are merged in ascending id order; [`menusuite-levels.json`](../../catalog/menusuite-levels.json) names the levels `[PRODUCT]`. An entry with a blank type changes a node from a lower level, and `Deleted=Yes` hides one. A single MenuSuite therefore cannot be judged alone, and removing a node means repairing the `NextNodeID` or `FirstChild` that points at it.
- **OBJ-072** How layers combine. Order by the MenuSuite's *id*, not by file name:
  - properties overwrite one by one; captions merge per language, so a layer adding `DEU` keeps the `ENU` below it;
  - two layers may both insert after the same node. The later one takes over `NextNodeID`; the earlier node still names its own successor and is placed before that;
  - a layer can change a node that no loaded layer defines. Show it as unresolved, not as an error.
- **OBJ-070** `[PRODUCT]` The menu items of a MenuSuite name an object by type and number, and that counts as a reference to the object. MenuSuite has no code. From practice: In an export, `MENUNODES` is a linked tree by GUID (`NextNodeID`, `FirstChild`, `ParentNodeID`), and the object stands in `RunObjectType` and `RunObjectID`.

## Object identity

- **OBJ-080** `[CORPUS]` Objects are identified by **type and id**. Declarations and properties use the id (`Record 18`), code and filters the name (`DATABASE::Customer`). Every feature must index both.
- **OBJ-082** `[MS]` The number after [`Text`](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/text-data-type) and [`Code`](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/code-data-type) is a length, not an object id: `Code[20]` is not table 20. From practice: So are the numbers after `Binary` and `OCX`, as lengths or versions. Only `Record`, `Page`, `Report`, `Codeunit`, `Query`, `XMLport` and `TestPage` refer to an object.
- **OBJ-081** Files on disk are not authoritative: an object absent from the workspace may still exist in the database. *Unknown* is not *wrong*: report a missing object only when the workspace is declared complete.
