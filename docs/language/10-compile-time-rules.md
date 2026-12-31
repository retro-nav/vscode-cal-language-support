# 10 Compile-time rules

*Came here from a message in VS Code? [Which errors there are, and how to switch one off](../features.md#errors).*

What C/SIDE rejects, so what may be shown as an **error**. Style and best practice are deliberately absent: a language server that mixes opinion with errors is not trusted.

| Rule | Condition | Evidence |
| --- | --- | --- |
| **SEM-001** | syntax not allowed by chapters 01–06 | `[MS]` |
| **SEM-002** | `;` before `ELSE` in an `IF` | `[MS]` |
| **SEM-003** | unknown name, when every scope searched is fully known (RES-004) | `[PRODUCT]` 509 |
| **SEM-004** | two variables of one name in one scope. Two *functions* of one name: DCL-022 | `[PRODUCT]` 510 |
| **SEM-005** | assignment or argument between type groups with no conversion | from practice |
| **SEM-006** | operator applied to a type it does not accept, including `A = 1 AND B = 2` | `[PRODUCT]` 202 and 216 say that it happens; for which types, from practice |
| **SEM-007** | condition of `IF`, `WHILE`, `UNTIL` is not `Boolean` | `[PRODUCT]` 200, 201 |
| **SEM-008** | too few or too many arguments; a skipped optional argument | `[PRODUCT]` 207, 210; skipped `[MS]` |
| **SEM-009** | `VAR` argument is not a variable (EXP-022) | from practice; a column of a query `[PRODUCT]` 287 |
| **SEM-010** | `EXIT(value)` where nothing is returned (STM-041) | `[MS]` |
| **SEM-011** | publisher with code, variables or a return value | `[PRODUCT]` 800, 801, 802 |
| **SEM-012** | subscriber signature does not fit a known publisher; a different `VAR` alone is not enough (DCL-047) | from practice |
| **SEM-013** | `TryFunction` with its own return value | `[PRODUCT]` 431 |
| **SEM-014** | `CASE` on a record | `[MS]` ([CASE](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/c-al-conditional-statements)) |
| **SEM-015** | array with over 10 dimensions or 1,000,000 elements | `[MS]`, elements `[PRODUCT]` 272 |
| **SEM-016** | unknown option member where the option is fully known | `[OPEN]` [OQ-10](open-questions.md) |
| **SEM-017** | subscriber with a return value | `[PRODUCT]` 804 |

Numbers behind `[PRODUCT]` are messages of the compiler and editors of C/SIDE (`fin.etx`, section `C/AL_Edit`). Such a message proves that C/SIDE rejects this, not where exactly the line runs.

The help describes failed conversions as run-time errors only. C/SIDE also rejects impossible ones when compiling; rules without proof need a compile test before they become error diagnostics ([OQ-15](open-questions.md)).

The NAV Server compiler has its own messages, which confirm what is checked `[PRODUCT]`: unknown identifier, undefined function, wrong number of parameters, duplicate identifier, a field that is not in the table, illegal expression in `CASE`, illegal `WITH`, and record fields passed by reference. They do not say what C/SIDE accepts first.

## Run-time errors we can foresee

Valid to compile, certain or likely to fail. Show as warnings at most: constant overflow into `Text[n]` or `Code[n]`; `Code` compared with a lower-case literal; `0D` arithmetic; a literal array index out of bounds; database writes inside a `TryFunction` (rejected by default server settings).

Rules without proof must be confirmed before they become a warning, unless the owner decides otherwise, as for SEM-057 on 2026-12-29. None applies when a type or table involved is unknown (SEM-100).

### Wrong result or error

| Rule | What happens | Evidence |
| --- | --- | --- |
| **SEM-050** | a value assigned to a `FlowFilter` field is stored but does not filter. Suspicious only when a FlowField is calculated afterwards; as a plain store it works, and Microsoft uses it so | `[PRODUCT]` |
| **SEM-051** | `CALCFIELDS` takes only FlowFields and BLOBs, `SETAUTOCALCFIELDS` only FlowFields. A BLOB in the second is not reported: nobody has seen what happens | `[MS]` |
| **SEM-052** | comparing a `GUID` with `''` fails; use `ISNULLGUID` | from practice |
| **SEM-053** | `GET` with **more** values than the primary key has fields. Fewer are legal: the rest are taken as `0` or `''`. `Setup.GET;` relies on it, and so does a single `RecordID`. Not checked for tables of the platform | `[MS]`; too many: a run-time error, `[PRODUCT]` 200 of the database messages |
| **SEM-054** | `TRANSFERFIELDS` pairs fields by **number**. A different type, or a value too long for the target, is an error; only `Text` and `Code` are converted. A different *name* moves data silently to the wrong place. Only types are checked, of ordinary fields that are not disabled, in two known tables, and not where the call leaves the primary key alone | `[MS]` [help](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/transferfields-function--record-), names from practice |
| **SEM-055** | `SETRANGE` takes the limits of a range, as values of the field's type: `*` or `..` in one belongs in `SETFILTER` | `[MS]`: `SETRANGE(F,'100','200')` is the filter `>=100&<=200` |
| **SEM-056** | a `CALCDATE` formula without `<…>` is read in the user's language | `[MS]` |
| **SEM-057** | a placeholder for which no value is given stays in the text, and the user reads `%1`. A value too many has no effect. Translations of one text should have the same placeholders (DCL-015): without `%1` the value is not shown | `[MS]` `%1` is replaced by the value that is given. What becomes of a `%1` or a value without a partner is known from practice only: the help does not say it |
| **SEM-058** | option captions and option members differ in number, which shifts every later caption (PRP-053). `ENU={Locked}` is a note, and no caption. A control may show fewer options on purpose, so there only a language that has fewer than the others counts | `[MS]` more captions than options fail when chosen, and fewer limit the choice; `[PRODUCT]` 1,919 of 1,921 captions in CRONUS's tables fit |
| **SEM-059** | a field shorter than the key it relates to; each branch of a conditional relation is judged alone | from practice |
| **SEM-060** | inserting several temporary records without setting their `AutoIncrement` field (OBJ-017). One insert alone proves nothing | `[MS]` |
| **SEM-061** | `SETRECORD` of a page cannot use a temporary record, says the [help](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/setrecord-function--page-). CRONUS does it 6 times all the same, so it is only a hint | `[MS]`, against `[PRODUCT]` |
| **SEM-062** | a value that may be longer than the text it is assigned to (TYP-036): another variable or field, the result of a function, a constant in any language, or a sum of them. `COPYSTR` with a length makes it safe, a start behind the first letter makes it shorter, and so does asking for its `STRLEN`. In `T := T + ','` only what is added counts. A value whose length nobody knows is not reported | `[MS]` for `Text`, `[PRODUCT]` for `Code` |
| **SEM-063** | `CONFIRM` where no user is present (job queue, web service). Code that mentions `GUIALLOWED` has considered it | from practice |
| **SEM-064** | an odd number of quotes in a complete filter text. Parts joined with `+` cannot be judged | from practice |
| **SEM-065** | `*`, `?` and a placeholder in one `SETFILTER` text ([OQ-19](open-questions.md)) | `[OPEN]` |
| **SEM-066** | `LOCKTABLE` after the record was read, and not read again behind it: what was read may already have changed. Not for temporary records | `[MS]` |
| **SEM-067** | a relation, formula or `SourceField` naming a table or field that does not exist. Only in a complete workspace (OBJ-081) | from practice |
| **SEM-068** | an option value beyond the end of the list | from practice |
| **SEM-069** | a local that is read although no assignment can have run before. Reading a default on purpose is common: counters, flags set in one branch | from practice |
| **SEM-070** | `DELETEALL` or `MODIFYALL` with no filter since the last `RESET`. `MARKEDONLY` and `SETRECFILTER` also narrow | from practice |
| **SEM-071** | a single-field primary key that accepts a blank: the first unfinished record takes it. Not for keys filled from a number series, nor for setup tables | from practice |
| **SEM-072** | `FIELDNAME` or `TABLENAME` in a message: users see the untranslated name | `[MS]` |
| **SEM-074** | in a write transaction, `RUNMODAL` of a page, `RUNMODAL` of a report with its request page, and `CODEUNIT.RUN` whose result is used. Each needs a `COMMIT` first. A transaction is certain only after `INSERT`, `MODIFY`, `DELETE` or `RENAME` as a statement of its own, on a record that is certainly in the database (OBJ-016, OBJ-018), on every way that leads here. Calls of other functions may have committed, so nothing is known behind them | `[PRODUCT]` a message of the platform names all three: *Form.RunModal is not allowed in write transactions* |
| **SEM-075** | `INSERT`, `MODIFY`, `MODIFYALL`, `RENAME`, `DELETE`, `DELETEALL`, `ADDLINK`, `DELETELINK` or `DELETELINKS` in a try function whose result is used: a run-time error, unless the server has `DisableWriteInsideTryFunctions` set to `false`. What is written then stays when the function fails. Called as a statement, it is an ordinary function (EXP-024). Only what stands in the function itself is seen, and only for `Record`. The help lists `COMMIT` too, but CRONUS has it in two such functions that write nothing else, so it is not reported | `[MS]` [help](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/handling-errors-by-using-try-functions) |
| **SEM-076** | `CONFIRM` or `STRMENU` after a write or `LOCKTABLE`: the locks stay until the transaction ends, so others wait for the user | `[MS]` for the [locks](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/locktable-function--record-) |
| **SEM-077** | a loop changes a field of its current key (`SETCURRENTKEY`) and saves the record. `NEXT` goes on from the values in the record, so it may pass over some or meet one again. `FINDSET(TRUE,TRUE)` announces such a change | `[MS]` [`NEXT`](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/next-function--record-), [`FINDSET`](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/findset-function--record-) |
| **SEM-078** | `SETFILTER(F,Rec.Name)`: the text is an expression, so a `&`, `\|` or `*` in it works as a sign of the filter. `SETRANGE` takes a value (SEM-055). Fields whose name says that they hold a filter are left out | `[MS]` [help](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/setfilter-function--record-) |
| **SEM-079** | words written directly in `MESSAGE`, `ERROR` or `CONFIRM`: only text constants have several languages (DCL-010). Units, codes and addresses are no words | follows from DCL-010 |
| **SEM-073** | `COMMIT` in a loop: it ends the write transaction, so an error in a later round does not undo the earlier ones | `[MS]` |

### Correct but slow

| Rule | Better | Evidence |
| --- | --- | --- |
| **SEM-080** | `ISEMPTY` instead of comparing `COUNT` with 0 | `[MS]` |
| **SEM-081** | `SETAUTOCALCFIELDS` before a loop instead of `CALCFIELDS` in every round of it, for the record that the loop goes through | `[MS]` |
| **SEM-082** | `FINDSET` for loops, `FINDFIRST` for one record. `FINDFIRST` followed by `NEXT`, or `FINDSET` without one, is suspicious. The `NEXT` may stand anywhere later in the function | `[MS]` |
| **SEM-083** | no `SumIndexFields` on a unique key: every total covers one record | from practice |

### Without effect

These are no mistakes, and no source says that C/SIDE minds. The editor only fades them. CRONUS has no code of the last kind, and does not show which of its variables are unused.

| Rule | What | Evidence |
| --- | --- | --- |
| **SEM-090** | a local variable that nothing in its function names. In doubt it is used (RES-033) | follows from DCL-001 |
| **SEM-091** | a parameter that nothing in its function names, unless somebody else decides which parameters there are (DCL-032). Callers may still pass it | follows from DCL-001 |
| **SEM-093** | a global variable or text constant that nothing in its object names. Other objects cannot name it, except subscribers of an event with `GlobalVarAccess` (DCL-042) | follows from DCL-001, DCL-042 |
| **SEM-094** | a `LOCAL` function that nothing in its object names, itself aside, and that the platform does not call (DCL-032). A text that is only its name counts as a use: a button of a notification names its function so | follows from DCL-020, DCL-032 |
| **SEM-092** | code behind a statement that always ends the function, the trigger or the round of the loop (STM-043) | follows from STM-043 |

### A matter of taste

What a project may want to know about its code, by our own definition and not by one of C/AL. Each of these is a rule that a project switches on.

| Rule | What | Evidence |
| --- | --- | --- |
| **SEM-110** | how hard a function or trigger is to follow: every condition and loop counts 1, and 1 more for each that it stands in; a run of the same logical operator 1; a call of itself 1; an `IF` that only leaves nothing. [The table](../../specs/007-rule-sets.md#how-hard-a-function-is-to-follow) | our definition, after [ALCops](https://alcops.dev/docs/analyzers/lintercop/lc0090/) |

| **SEM-111** | `WITH` inside of `WITH`: the inner one wins (STM-030), and nobody sees it | after CodeCop AA0040 |
| **SEM-112** | a Boolean compared with `TRUE` or `FALSE` | after the C/AL guidelines |
| **SEM-113** | `BEGIN` and `END` around a single statement. Not when it ends with an `IF` that has no `ELSE`: one behind the block would change its owner | after CodeCop AA0005 |
| **SEM-114** | `PAGE.RUN(21)` instead of `PAGE::"Customer Card"`; 0 is no object | after ALCops LC0003 |
| **SEM-115** | `ASSERTERROR` outside of test code (STM-050) | after CodeCop AA0161 |
| **SEM-116** | `STRSUBSTNO` directly in `MESSAGE`, `ERROR` or `CONFIRM`, which fill in values themselves (SEM-057) | after CodeCop AA0231 |
| **SEM-117** | a local variable that only gets values. Not when a call is part of the value: `Ok := Rec.INSERT` keeps an error away (EXP-023) | after CodeCop AA0206 |
| **SEM-118** | a local variable or parameter that is used, and hides a global variable or a field of the same name (RES-001) | after CodeCop AA0198, AA0202, AA0244, AA0245 |
| **SEM-119** | a temporary record without *Temp* in its name. *Tmp* counts too, *Template* does not | after CodeCop AA0073 |

### How often Microsoft does it

Rows with a code were counted by the checks themselves in 55,587 functions of CRONUS (`product-warnings`), the others by text search, so approximately. A check that fires often on code that has worked for years is a matter of style, whatever its reasoning. If this column is large, it is at most a **hint**. Since milestone 5 all of these are code rules, and none counts without the project's rule file ([ADR 0006](../decisions/0006-code-rules.md)).

| Check | Fires in CRONUS | Conclusion |
| --- | --- | --- |
| `field-not-calculated` (SEM-051) | 0 of 1,965 calls | warning |
| `too-many-key-values` (SEM-053) | 0 of 12,505; *fewer*: about 1,900 | warning; fewer is normal |
| `filter-as-value` (SEM-055) | 0 of 24,563 | warning |
| `formula-in-one-language` (SEM-056) | 0 of 639 | warning |
| `placeholder-without-value` (SEM-057) | 25 of 11,525, as far as looked at real mistakes | warning |
| a value without a placeholder (SEM-057) | 93 | not built: it does no harm |
| `placeholders-differ` (DCL-015) | CRONUS has one language; in 220 other files 1, a real mistake | warning |
| `option-captions-differ` (SEM-058) | 2 of 1,921, both real mistakes (tables 274 and 5505) | warning |
| `untranslated-name` (SEM-072) | 9 | warning |
| `commit-in-loop` (SEM-073) | 38 of 774 | hint |
| `locked-after-reading` (SEM-066) | 14 of 913 | hint |
| `count-compared-with-zero` (SEM-080) | 57 of 874 | hint |
| `findset-without-loop`, `findfirst-before-loop` (SEM-082) | 0 of 2,752; 61 of 3,173 | hint. The first says nothing about globals, `VAR` parameters and records that are passed on, whose loop may stand elsewhere |
| `useless-silencing` (FMT-061) | none: our own comment | hint. Only where the check it names counts and could look: not behind a syntax error, nor where the rule is off or normal |
| `unused-object`, `unused-field`, `unused-function` (RES-030) | not measured: nobody uses all of the standard application | hint. No source can prove that something is unused (RES-032) |
| `calculated-in-loop` (SEM-081) | 140 of 1,904 | hint |
| `text-too-long` (SEM-062) | 50, each of them possible by the declared lengths. With texts that only grow, `T := T + ','`, it was 102 | warning |
| `page-in-transaction`, `run-result-in-transaction` (SEM-074) | 0 of 2,213 `RUNMODAL` | warning |
| `write-in-try-function` (SEM-075) | 0 in the 138 try functions that their own object calls; 2 with `COMMIT`, which is not reported | warning |
| `fields-do-not-fit` (SEM-054) | 0 of 555 | warning |
| `temporary-record-for-page` (SEM-061) | 6 of 152 | hint, although the help forbids it |
| `text-not-translatable` (SEM-079) | 0 of 7,555 calls | warning |
| `question-in-transaction` (SEM-076) | 4 of 1,110 | hint |
| `key-changed-in-loop` (SEM-077) | 12 | hint |
| `value-as-filter` (SEM-078) | 147 | hint |
| `nested-with` (SEM-111) | 4 of 4,110 | hint |
| `compared-with-true` (SEM-112) | 70 | hint |
| `needless-begin` (SEM-113) | 709 | hint |
| `object-by-number`, `asserterror-outside-tests` (SEM-114, 115) | 0 | hint: a matter of taste, whatever the number |
| `needless-strsubstno` (SEM-116) | 325 of 7,555 | hint |
| `assigned-not-used` (SEM-117) | 17 | hint |
| `name-hides-another` (SEM-118) | 2,613 of 213,677 local variables and parameters | hint. Many, but CodeCop asks for it, and the rule has its own switch |
| `temporary-without-temp` (SEM-119) | 68 among local variables | hint |
| `complex-function` (SEM-110) | 1,610 functions of 55,587 have more than 15 points, 798 more than 25, 243 more than 50 | hint, limit 15 |
| `CONFIRM` without `GUIALLOWED` (SEM-063) | 871 of 912 functions | not built: style |
| `DELETEALL` or `MODIFYALL` without a visible filter (SEM-070) | about 1,200 of 2,470 | not built: style; most are temporary records or filtered by the caller |
| `GET` without using its result | 6,728 | not a mistake: it stops with an error when nothing is found (EXP-023) |
| `WITH` | 4,110 | not a mistake |

## Certainty

- **SEM-100** Every diagnostic is computed from facts marked *known*. One unknown type or missing object makes the result unknown, and nothing is reported.
- **SEM-101** Zero false errors on compiled code is a release gate: exported objects compiled in C/SIDE, so any error we report on them is our bug.
