# 10 Compile-time rules

What C/SIDE rejects, so what may be shown as an **error**. Style and best practice are deliberately absent: a language server that mixes opinion with errors is not trusted.

| Rule | Condition | Evidence |
| --- | --- | --- |
| **SEM-001** | syntax not allowed by chapters 01–06 | `[MS]` |
| **SEM-002** | `;` before `ELSE` in an `IF` | `[MS]` |
| **SEM-003** | unknown name, when every scope searched is fully known (RES-004) | `[PRODUCT]` 509 |
| **SEM-004** | two variables of one name in one scope. Two *functions* of one name: DCL-022 | `[PRODUCT]` 510 |
| **SEM-005** | assignment or argument between type groups with no conversion | `[OBS]` |
| **SEM-006** | operator applied to a type it does not accept, including `A = 1 AND B = 2` | `[PRODUCT]` 202 and 216 say that it happens; for which types, `[OBS]` |
| **SEM-007** | condition of `IF`, `WHILE`, `UNTIL` is not `Boolean` | `[PRODUCT]` 200, 201 |
| **SEM-008** | too few or too many arguments; a skipped optional argument | `[PRODUCT]` 207, 210; skipped `[MS]` |
| **SEM-009** | `VAR` argument is not a variable (EXP-022) | `[OBS]`; a column of a query `[PRODUCT]` 287 |
| **SEM-010** | `EXIT(value)` where nothing is returned (STM-041) | `[MS]` |
| **SEM-011** | publisher with code, variables or a return value | `[PRODUCT]` 800, 801, 802 |
| **SEM-012** | subscriber signature does not fit a known publisher | `[OBS]` |
| **SEM-013** | `TryFunction` with its own return value | `[PRODUCT]` 431 |
| **SEM-014** | `CASE` on a record | `[MS]` ([CASE](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/c-al-conditional-statements)) |
| **SEM-015** | array with over 10 dimensions or 1,000,000 elements | `[MS]`, elements `[PRODUCT]` 272 |
| **SEM-016** | unknown option member where the option is fully known | `[OPEN]` [OQ-10](open-questions.md) |
| **SEM-017** | subscriber with a return value | `[PRODUCT]` 804 |

Numbers behind `[PRODUCT]` are messages of the compiler and editors of C/SIDE (`fin.etx`, section `C/AL_Edit`). Such a message proves that C/SIDE rejects this, not where exactly the line runs.

The help describes failed conversions as run-time errors only. C/SIDE also rejects impossible ones when compiling; rules tagged `[OBS]` need a compile test before they become error diagnostics ([OQ-15](open-questions.md)).

The NAV Server compiler has its own messages, which confirm what is checked `[PRODUCT]`: unknown identifier, undefined function, wrong number of parameters, duplicate identifier, a field that is not in the table, illegal expression in `CASE`, illegal `WITH`, and record fields passed by reference. They do not say what C/SIDE accepts first.

## Run-time errors we can foresee

Valid to compile, certain or likely to fail. Show as warnings at most: constant overflow into `Text[n]` or `Code[n]`; `Code` compared with a lower-case literal; `0D` arithmetic; a literal array index out of bounds; database writes inside a `TryFunction` (rejected by default server settings).

Rules tagged `[OBS]` must be confirmed before they become a warning. None applies when a type or table involved is unknown (SEM-100).

### Wrong result or error

| Rule | What happens | Evidence |
| --- | --- | --- |
| **SEM-050** | a value assigned to a `FlowFilter` field is stored but does not filter. Suspicious only when a FlowField is calculated afterwards; as a plain store it works, and Microsoft uses it so | `[PRODUCT]` |
| **SEM-051** | `CALCFIELDS` and `SETAUTOCALCFIELDS` take only FlowFields and BLOBs | `[MS]` |
| **SEM-052** | comparing a `GUID` with `''` fails; use `ISNULLGUID` | `[OBS]` |
| **SEM-053** | `GET` with **more** values than the primary key has fields. Fewer are legal: the rest are taken as `0` or `''`. `Setup.GET;` relies on it, and so does a single `RecordID` | `[MS]` |
| **SEM-054** | `TRANSFERFIELDS` pairs fields by **number**. A different type, or a value too long for the target, is an error; a different *name* moves data silently to the wrong place | `[MS]`, names `[OBS]` |
| **SEM-055** | `SETRANGE` takes values literally: `*` or `..` in one belongs in `SETFILTER` | `[OBS]` |
| **SEM-056** | a `CALCDATE` formula without `<…>` is read in the user's language | `[MS]` |
| **SEM-057** | placeholders and arguments differ in number, or between translations of one text (DCL-015) | `[OBS]` |
| **SEM-058** | option captions and option members differ in number, which shifts every later caption (PRP-053) | `[OBS]` |
| **SEM-059** | a field shorter than the key it relates to; each branch of a conditional relation is judged alone | `[OBS]` |
| **SEM-060** | inserting several temporary records without setting their `AutoIncrement` field (OBJ-017). One insert alone proves nothing | `[MS]` |
| **SEM-061** | `SETRECORD` with a temporary record is not allowed | `[MS]` |
| **SEM-062** | a text of unknown length assigned to a shorter field; `COPYSTR` with a constant length makes it safe | `[OBS]` |
| **SEM-063** | `CONFIRM` where no user is present (job queue, web service). Code that mentions `GUIALLOWED` has considered it | `[OBS]` |
| **SEM-064** | an odd number of quotes in a complete filter text. Parts joined with `+` cannot be judged | `[OBS]` |
| **SEM-065** | `*`, `?` and a placeholder in one `SETFILTER` text ([OQ-19](open-questions.md)) | `[OPEN]` |
| **SEM-066** | `LOCKTABLE` after the record was read: what was read may already have changed | `[MS]` |
| **SEM-067** | a relation, formula or `SourceField` naming a table or field that does not exist. Only in a complete workspace (OBJ-081) | `[OBS]` |
| **SEM-068** | an option value beyond the end of the list | `[OBS]` |
| **SEM-069** | a local that is read although no assignment can have run before. Reading a default on purpose is common: counters, flags set in one branch | `[OBS]` |
| **SEM-070** | `DELETEALL` or `MODIFYALL` with no filter since the last `RESET`. `MARKEDONLY` and `SETRECFILTER` also narrow | `[OBS]` |
| **SEM-071** | a single-field primary key that accepts a blank: the first unfinished record takes it. Not for keys filled from a number series, nor for setup tables | `[OBS]` |
| **SEM-072** | `FIELDNAME` or `TABLENAME` in a message: users see the untranslated name | `[MS]` |
| **SEM-073** | `COMMIT` in a loop: what was committed cannot be rolled back | `[OBS]` |

### Correct but slow

| Rule | Better | Evidence |
| --- | --- | --- |
| **SEM-080** | `ISEMPTY` instead of comparing `COUNT` with 0 | `[MS]` |
| **SEM-081** | `SETAUTOCALCFIELDS` before a loop instead of `CALCFIELDS` in it | `[MS]` |
| **SEM-082** | `FINDSET` for loops, `FINDFIRST` for one record. `FINDFIRST` followed by `NEXT`, or `FINDSET` without one, is suspicious. The `NEXT` may stand anywhere later in the function | `[MS]` |
| **SEM-083** | no `SumIndexFields` on a unique key: every total covers one record | `[OBS]` |

### Without effect

These are no mistakes, and no source says that C/SIDE minds. The editor only fades them. CRONUS has no code of the last kind, and does not show which of its variables are unused.

| Rule | What | Evidence |
| --- | --- | --- |
| **SEM-090** | a local variable that nothing in its function names. In doubt it is used (RES-033) | follows from DCL-001 |
| **SEM-091** | a parameter that nothing in its function names, unless somebody else decides which parameters there are (DCL-032). Callers may still pass it | follows from DCL-001 |
| **SEM-092** | code behind a statement that always ends the function, the trigger or the round of the loop (STM-043) | follows from STM-043 |

### How often Microsoft does it

Counted in the 57,900 functions of CRONUS by text search, so approximate. A check that fires often on code that has worked for years is a matter of style, whatever its reasoning. **Off by default** if this column is large.

| Check | Fires in CRONUS | Conclusion |
| --- | --- | --- |
| `CALCFIELDS` on a normal field (SEM-051) | 0 of 1,918 | safe as a warning |
| too many values for `GET` (SEM-053) | 0 of 11,844; *fewer*: 1,876 | safe; fewer is normal |
| filter characters in `SETRANGE` (SEM-055) | 0 | safe |
| `CALCDATE` without `<…>` (SEM-056) | 0 | safe |
| `FIELDNAME` in a message (SEM-072) | 6 | safe |
| `COMMIT` in a `REPEAT` loop (SEM-073) | 33 functions | hint |
| `LOCKTABLE` after reading (SEM-066) | 45 of 728 | hint |
| `COUNT` compared with 0 (SEM-080) | 57 | hint |
| `FINDSET` without `NEXT`; `FINDFIRST` with it (SEM-082) | 76 of 2,290; 112 of 2,829 | hint |
| `CALCFIELDS` in a loop (SEM-081) | 155 functions | hint |
| `CONFIRM` without `GUIALLOWED` (SEM-063) | 871 of 912 functions | off |
| `DELETEALL` or `MODIFYALL` without a visible filter (SEM-070) | about 1,200 of 2,470 | off; most are temporary records or filtered by the caller |
| `GET` without using its result | 6,728 | not a mistake: it stops with an error when nothing is found (EXP-023) |
| `WITH` | 4,110 | not a mistake |

## Certainty

- **SEM-100** Every diagnostic is computed from facts marked *known*. One unknown type or missing object makes the result unknown, and nothing is reported.
- **SEM-101** Zero false errors on compiled code is a release gate: exported objects compiled in C/SIDE, so any error we report on them is our bug.
