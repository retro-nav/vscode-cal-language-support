# 03 Types

*Came here from a message in VS Code? [Which errors there are, and how to switch one off](../features.md#errors).*

Catalog: [`types.json`](../../catalog/types.json), [`option-types.json`](../../catalog/option-types.json). Source: [C/AL Data Types](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/c-al-data-types).

## Inventory

- **TYP-001** `[MS]` Fundamental: `Boolean`, `Integer`, `BigInteger`, `Decimal`, `Byte`, `Char`, `Option`, `Text`, `Code`, `Date`, `Time`, `DateTime`, `Duration`, and platform options such as `Action`, `ClientType`, `ExecutionMode`, `TextEncoding`, `TransactionType`.
- **TYP-002** `[MS]` Complex: `Record`, `RecordRef`, `FieldRef`, `KeyRef`, `RecordID`, `Codeunit`, `Page`, `Report`, `XMLport`, `Query`, `TestPage`, `TestRequestPage`, `Dialog`, `File`, `InStream`, `OutStream`, `BigText`, `BLOB`, `GUID`, `DateFormula`, `Variant`, `DotNet`, `Automation`, `OCX`, `FilterPageBuilder`, `Notification`, `SessionSettings`, `TableFilter`.
- **TYP-003** `[MS]` Field-only: `BLOB`, `Media`, `MediaSet`, `TableFilter`, and the legacy `OemText`, `OemCode`.
- **TYP-004** `[MS]` Values and ranges: `Integer` ±2,147,483,647. `Char` is 16-bit (0–65535). `Byte` is 0–255. `Text`/`Code` fields hold up to 250 characters, `Code` variables up to 1024; `Text` variables may be unbounded.
- **TYP-005** `[MS]` `Code` upper-cases and trims on assignment, so `Code` compared with a lower-case literal is always false.
- **TYP-006** `[MS]` `Option` is a zero-based integer with named values. Order defines ordinals, so inserting a value in the middle changes stored data.

## How a type is written

| Where | Form | Example |
| --- | --- | --- |
| **TYP-010** `[CORPUS]` variable, parameter, return | length in brackets | `Text[250]` `Code[20]` `Text` |
| **TYP-011** `[CORPUS]` `FIELDS` column | length appended | `Text250` `Code20` |
| **TYP-012** `[CORPUS]` object types | numeric id | `Record 18` `Codeunit 80` `TestPage 21` |
| **TYP-013** `[CORPUS]` temporary | prefix | `TEMPORARY Record 18` |
| **TYP-014** `[CORPUS]` arrays | prefix, before `TEMPORARY` | `ARRAY [2,3] OF Text[30]` |
| **TYP-015** `[CORPUS]` option | the values as a string | `'Open,Released, ,Closed'` |
| **TYP-016** `[CORPUS]` .NET | quoted assembly and type | `DotNet "'mscorlib'.System.String"` |
| **TYP-017** COM | quoted GUIDs, version and names | `Automation "{…} 1.0:{…}:'Library'.Class"` |
| **TYP-018** `[CORPUS]` property values | type and id joined | `SourceTable=Table18` `CardPageID=Page21` |

- **TYP-019** `[CORPUS]` Modifiers follow the type: `INDATASET`, `WITHEVENTS`, `RUNONCLIENT`, `SUPPRESSDISPOSE`, `SECURITYFILTERING(Filtered)`.
- **TYP-020** `[MS]` Arrays: up to 10 dimensions and 1,000,000 elements. Indexes start at **1**. `A[1,2]` and `A[1][2]` are equivalent.
- **TYP-021** `[MS]` `Text` and `Code` can be indexed; the element is a `Char`: `S[1] := 'A'`.

```ebnf
Type        = [ "ARRAY" "[" Int { "," Int } "]" "OF" ] [ "TEMPORARY" ] TypeName { Modifier } ;
TypeName    = SimpleType [ "[" Int "]" ] | ObjectType Int | OptionString
            | ( "DotNet" | "Automation" | "OCX" ) QuotedName ;
```

## Conversion

- **TYP-030** `[MS]` Implicit conversion is allowed within the numeric group (`Char`, `Byte`, `Option`, `Integer`, `BigInteger`, `Duration`, `Decimal`) and within the string group (`Text`, `Code`). A value that does not fit is a **run-time** error, not a compile error. ([assignment tables](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/c-al-variables))
- **TYP-031** `[MS]` In an expression the less general operand is converted: `Char` → `Integer` → `Decimal`; `Code` → `Text`.
- **TYP-032** `[MS]` There is no implicit conversion between groups. `FORMAT` makes text; `EVALUATE` parses it.
- **TYP-033** `[MS]` `Variant` accepts any value. Test with `ISTEXT`, `ISRECORD` and so on.
- **TYP-034** `[PRODUCT]` A text and a `GUID` are converted into each other: `NullGuid := '00000000-0000-0000-0000-000000000000'` and `GraphSubscription.Id := CREATEGUID`. A text that is no GUID fails when it runs.
- **TYP-035** `[PRODUCT]` A text of one character can be assigned to a `Char` and compared with it: `FormatString[1] := '#'`, `Formula[i] = '('`. For `Byte` `[CORPUS]`. CRONUS does this only with texts in quotes; whether a text variable is accepted is not known.
- **TYP-036** `[MS]` A text longer than `Text[n]` is a run-time error, and nothing is cut off: `'123456abc'` for a `Text[6]` ([help](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/text-data-type)). `[PRODUCT]` Assigning to a `Code[n]` is compiled to the same operation, which gets the length of the target, so it fails alike. `EXIT(value)` is compiled so too. An argument for a shorter parameter goes through another operation, and whether that cuts or fails is not known. A `Code` loses the blanks around it `[MS]`, so they need no room.

### Arithmetic results

The help tabulates results for `+` only, and `Time - Time` as an example ([rules](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/type-conversion-rules-for-arithmetic-operators), [examples](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/arithmetic-operators)). The rest is inferred and tagged so.

| Rule | Operation | Result | Evidence |
| --- | --- | --- | --- |
| **TYP-040** | number `+` number | the more general type; `Char`, `Byte` and `Option` give `Integer` | `[MS]` |
| **TYP-041** | number `- *` number | as for `+` | `[PRODUCT]` |
| **TYP-042** | number `/` number | `Decimal`, also for two integers | `[PRODUCT]` |
| **TYP-043** | `DIV`, `MOD` | whole-number result, `Integer` for integers | `[PRODUCT]` |
| **TYP-044** | `Date + n` | `Date` | `[MS]` |
| **TYP-045** | `Date - n`; `Date - Date` | `Date`; `Integer` (days): CRONUS takes `MOD 99` of it | `[PRODUCT]` |
| **TYP-046** | `Time + n`; `Time - Time` | `Time`; `Integer` (milliseconds) | `[MS]` |
| **TYP-047** | `DateTime - DateTime`; `DateTime + n`, `DateTime - n` | `Duration`; `DateTime` | `[MS]` for a `Duration` ([Duration](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/duration-data-type)), `[PRODUCT]` for an integer: `NewDateTime += 60000 * 1000` |
| **TYP-048** | `Text + Text`, `Text + Code`; `Code + Code` | `Text`; `Code` | `[MS]` |

- **TYP-052** `[MS]` `-x` and `+x`: `Integer` for an `Option` or `Integer`, `Decimal` for a `Decimal` ([rules](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/type-conversion-rules-for-arithmetic-operators)). The table does not name `Char`, `Byte` and `BigInteger`, so their result is not known.
- **TYP-049** `[MS]` Arithmetic on `0D` or `0T` is a run-time error.
- **TYP-050** `[MS]` Comparisons, `IN`, `NOT`, `AND`, `OR` and `XOR` give `Boolean`. The logical operators take only `Boolean` operands.
- **TYP-051** `[MS]` Comparable pairs: numeric with numeric, string with string, and otherwise only the same type. String comparison is case-sensitive.
