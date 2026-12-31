# 09 Name resolution

*Came here from a message in VS Code? [Which errors there are, and how to switch one off](../features.md#errors).*

## Lookup order

**RES-001** An unqualified name in code is searched in this order; the first scope that has it wins:

1. Members of each enclosing `WITH` operand, innermost first. For a record: fields, then user functions of the table, then platform record functions. For a codeunit: its functions (STM-030).
2. Local variables, parameters and the named return value.
3. The implicit record, where there is one (OBJ-001 to OBJ-003).
4. Globals, functions and record-like names of the current object (data items, XMLport elements).
5. System variables and global platform functions.

| Order | Evidence |
| --- | --- |
| inner `WITH` before outer | `[MS]` |
| `WITH` before globals | `[PRODUCT]` one report has globals `AdjBase` and `AdjAmount` and a `WITH` over a table with fields of these names. The compiled code reads the fields |
| locals and parameters before the implicit record | `[PRODUCT]` some 60 functions have a parameter named like a field of `Rec`. The parameter is used every time |
| user functions before platform functions, if the number of arguments fits | `[PRODUCT]` RES-002 |
| `WITH` before locals; the implicit record before globals | `[OPEN]` [OQ-14](open-questions.md) CRONUS contains no such clash. Microsoft [documents](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/developer/devenv-deprecating-with-statements-overview) this order for AL |

- **RES-002** `[PRODUCT]` **Between a user function and a platform function of the same name, the number of arguments decides first.** Where it fits only one of them, that one is called. Codeunit 10 (`Type Helper`) has its own `Evaluate` with four parameters, and `EVALUATE(Decimal,Text)` in it reaches the platform's; `CurrPage.SETSELECTIONFILTER(ServLine)` reaches the platform's although the page has a `SetSelectionFilter()`. Table 130 has its own `GetURL`, and `GetURL` without arguments reaches it; so does `SetFilter` with one argument on table 6712.
  Where both fit, **a table's own function hides that of the record**: `TempEmailItem.Init` calls the `Init` of table 9500. **`CurrPage.` reaches the platform's function where that of the page is `LOCAL`**: page 5911 has a local `Caption()`, and both `CurrPage.CAPTION` and `CurrPage.CAPTION := …` in it use the caption of the page. For other functions this is `[OPEN]` ([OQ-18](open-questions.md), [OQ-23](open-questions.md)); show both. `SYSTEM.` is the explicit qualifier for global platform functions.
- **RES-003** `[PRODUCT]` A bare name that is both a field and a platform function without parameters is the **field**. Pages on the system table `Field` use `TableName`, and the compiled code reads field 3, not the function. `[OPEN]` [OQ-20](open-questions.md) With parentheses, as in `COUNT()` where the table has a field `Count`: not seen in CRONUS.
- **RES-004** If the record's table is not in the workspace, unqualified names inside its scope are **unknown**, not undefined. Do not fall through and bind to a global with false certainty.
- **RES-005** `[PRODUCT]` `DIALOG.` and `FILE.` can stand before platform functions as `SYSTEM.` does: `DIALOG.CONFIRM(…)`, `DIALOG.STRMENU(…)`, `DIALOG.ERROR(…)`, `FILE.EXISTS(…)`. A variable of that name comes first, and `File` is a common one.

## Qualified names

- **RES-010** `[CORPUS]` `Rec.X`: field, then function of the table, then record function.
- **RES-011** `[CORPUS]` `Codeunit.X`: non-local functions. The same holds for page, report, XMLport and query variables, plus their platform methods.
- **RES-012** `X::Y`: see EXP-040 to EXP-044.
- **RES-013** `DotNet` members cannot be resolved without the assembly. Classify as unknown members; never report them.
- **RES-014** `[CORPUS]` `Rec[1].Field`: the element of a record array has the array's record type.
- **RES-015** `[PRODUCT]` Data items and XMLport elements are names too, although no `VAR` declares them: `"G/L Account"."Income/Balance"` in a `SourceExpr` starts with the data item, named by its table when its name column is blank (OBJ-030).

## Shadowing traps worth showing

Correct programs that people misread. Good candidates for hover and hints:

- a local that hides a global of the same name (DCL-001);
- a name inside `WITH` that binds to a field although a variable with that name exists;
- a function argument that is a field of the receiver, not of `Rec` (EXP-030).

## References

**RES-020** Finding all uses of a field must cover: code; `CalcFormula`, `TableRelation`, views, links; `KEYS`, `SumIndexFields`, `FIELDGROUPS`; `SourceExpr` and other expression properties; `SourceField` in XMLports; event subscriber element arguments. It must also cover `Fields!` in report layouts (OBJ-034). Uses of an object: numeric ids in types and properties, `DATABASE::` and its siblings, `Permissions`, `RunObject`, MenuSuite items, event subscribers, and platform calls with a literal id (`PAGE.RUN(21)`).

**RES-022** `[PRODUCT]` An option member can be spelled like a table: `SKUCreationMethod::Location` is not a use of table `Location`. Only `DATABASE::` and its siblings name objects.

**RES-021** Names in strings (`SETVIEW`, `FIELDNO` arithmetic, `RecordRef.OPEN(18)`) are not references. Rename must warn that dynamic use cannot be seen.

**RES-023** Positions that are easily missed, each found through a wrong answer in practice: a single-word field without quotes (`Rec.Code`); a field named like a type (`Code`, `Date`); a table function called from a page without `Rec.`; calls and variables inside `SourceExpr`; `SORTING(…)` without `WHERE`, and the reverse; the second branch of an `IF … ELSE` relation; fields given by number (`Field3`); pages given by name; receivers with an index (`Buffer[1].Amount`); keys and field groups, which are *uses* and not declarations.

**RES-024** A word that matches is not a use. `TableRelation=Bin.Code WHERE (Location Code=FIELD(Code))` does not mention table `Location`; `Company.SETRANGE(Name,…)` inside a `Location` data item does not use `Location.Name`.

## Is it used at all?

"Unused" is a claim about the whole system, so it must be made carefully.

- **RES-030** Three states, not two: **unnamed** (nothing refers to it), **named only** (declared as a variable somewhere, but never run, called, bound or passed on), and **used**. Passing a variable to a function counts as use.
- **RES-031** Objects and functions that nothing names but the platform calls: event subscribers, publishers with subscribers, handlers of control add-ins and .NET events, triggers, everything in codeunits with a `Subtype` (DCL-032). Say *why* they are kept instead of hiding them.
- **RES-032** Invisible from the export: report layouts stored elsewhere, web services, job queue entries, menus outside the workspace, extensions. The result is a list to review, never an instruction to delete.
- **RES-033** When a name could be one of two things, count both. Missing an unused item costs nothing; calling a used one unused gets it deleted.
