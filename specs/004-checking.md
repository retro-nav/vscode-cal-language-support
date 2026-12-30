# 004 Checking and changing

Milestone 4. In progress since 2026-12-28, after [003](003-writing.md). Says what is wrong, and changes code across the workspace without breaking it.

**Requirements:** F-DIA-2, F-DIA-3, F-DIA-5, F-DIA-7, F-REF-1, F-REF-3, F-NAV-8, F-LNS-1, F-LNS-3, F-WSP-11, F-TRN-2, F-TRN-3, F-TST-2.
**Only if time allows (P3):** F-DIA-4, F-NAV-9, F-CMP-8, F-INL-7, F-INL-8, F-EDT-4, F-WSP-7, F-WSP-9.
**Rules:** `SEM-003`, `SEM-004`, `SEM-008`, `SEM-010`, `SEM-011`, `SEM-007`, `SEM-013` to `015`, `SEM-017`, `SEM-051`, `SEM-053`, `SEM-055` to `058`, `SEM-066`, `SEM-072`, `SEM-073`, `SEM-080` to `082`, `SEM-090` to `092`, `SEM-100`, `SEM-101`, `TYP-030` to `033`, `TYP-040` to `051`, `RES-021`, `RES-030` to `033`, `OBJ-064`, `OBJ-066`, and those that waited in [001](001-syntax.md#rules-that-wait) for milestone 4.

## Behaviour

1. **Only what is known is reported** (SEM-100). One unknown type or missing object, and nothing is said.
2. **An error is what C/SIDE rejects.** Only rules proven by Microsoft's help or by the product become errors. The rules that wait for [OQ-10 and OQ-15](../docs/language/open-questions.md), SEM-005, 006, 009, 012 and 016, are not shown; 005 and 006 are built and measured.
3. **CRONUS judges every check** (SEM-101). An error on compiled code is our bug. A warning that fires often there is at most a hint (off by default, until [005](005-project-checks.md) made code rules of them); the [counts](../docs/language/10-compile-time-rules.md#how-often-microsoft-does-it) say which.
4. **Checks never delay a key.** Syntax errors come first; the others follow for open documents only, the one in use first (Q-PER-1). At most 1,000 are shown in one document, errors first, marks for deleted objects among them, and a line without a code or switch says how many more there are: VS Code shows no more either.
5. **Each check has its code, its rule, and its switch** (F-DIA-6), or is silenced in one place by a comment with a reason, behind `BEGIN`, where it survives an import (FMT-061).
6. **Rename finds its places with the same function as references** (Q-COR-5). It shows a preview, refuses names that are taken, too long (LEX-004) or would be hidden, and warns that texts cannot be searched (RES-021). It refuses while the workspace is still being read, or when a file could not be read.
7. **An edit changes only what it must** (FMT-060): encoding, line endings, `@` numbers and columns stay.
8. **A number in a lens is the length of the list behind it.** It is counted only for what is visible. Where the files hold more than 50 MB nothing is counted unasked: the lens says *show uses*, and a click searches (Q-PER-4).
9. **"Never used" is not said without its reason** (RES-030 to 032), and nothing offers to delete.

## Acceptance

| # | Given | Then |
| --- | --- | --- |
| D1 | `cal-open-library`, NAV's exports, public projects; CRONUS (local) | no error; the number of each warning is published |
| D2 | a misspelt name where every scope is known; the same where one table is missing | one error; silence |
| D3 | too many and too few arguments, a skipped one, a name declared twice, `EXIT(1)` without a return value | one error each, on the right words |
| D4 | the correct code in [*Must stay silent*](../conformance/README.md#must-stay-silent) | silence |
| D5 | an unused local; a parameter of a subscriber that is not used | faded; silence (DCL-032) |
| D6 | code behind `EXIT`, `ERROR` and `CurrReport.SKIP` | faded, and only the part that cannot run |
| D7 | a field renamed that stands in each place of RES-020 | every place changes, with quotes where needed; all other bytes are the same; asking for references gives the same number as before |
| D8 | a new name that is taken, hidden by a local, or has 129 characters | refused, with the reason |
| D9 | each quick fix of F-REF-3 | the problem is gone, no new one comes, all other bytes are the same |
| D10 | a function that raises an event, with two subscribers | callers and callees in both directions, the subscribers among them |
| D11 | a lens on a function, a table and a field | its number equals the list (above 50 MB: no number, and a click gives the list, or the reason why there is none); scrolling through 3.5 MB stays within the budget of a key |
| D12 | an object whose file is deleted in the editor, or that is cut out of a document and saved; the same through a branch switch | everything that names it is marked until it is back; nothing |
| D13 | `%1` missing in one language; an option caption with one member too few | shown at the text; the placeholder also in hover, wherever the text is used |
| D14 | a comment that silences one check, with a reason, and without | silent; the comment itself is marked |
| D15 | one key in an object of 3.5 MB, all checks on | 100 ms at p95 until syntax errors are shown, through the packaged server |
| D16 | a set of files changed by rename and by each quick fix, imported in C/SIDE | compiles; needs somebody with C/SIDE ([roadblock 1](../docs/roadblocks.md)) |

## Not in this milestone

Lists of unused objects and missing translations (milestone 6); menu problems and tests by name (later); with the lists also objects that are *named only* (RES-030), which a lens calls used until then. Checks of other extensions (F-CHK-1). Style.

## Rules without a case

| Rule | Why |
| --- | --- |
| RES-030 | *used* and *unnamed* are about links between files: `use-lenses.test.ts`. *Named only* comes with the lists of milestone 6 |
| RES-031 | the reason is a text of the lens: `use-counts.test.ts` |
| RES-032 | the same: `use-lenses.test.ts` |
| RES-033 | says what to do in doubt; the cases of SEM-090 and SEM-091 show it |
| SEM-101 | is measured on real code: `corpus-problems`, `product-binding`, `product-types` |
| TYP-049 | an error at run time, which no check looks for |

## Work order

1. **Measure first:** *done* for SEM-003, 004 and 008 (`semantic-problems.ts`), shown since step 3. `product-binding` judges the names and the 254,104 calls in CRONUS, `corpus-problems` all three checks in files. The first run gave 65 wrong calls, each of them our mistake: the number of arguments decides between a user function and a platform function (RES-002, which said otherwise), assigning can call a function (EXP-026), and the catalog was wrong about `RUN` and `CurrPage.CAPTION`. Now none is left. `product-binding` also compares which function each of 35 name clashes reaches. An object that exists twice, or whose declarations have syntax errors, gives no report (SEM-100). SEM-004 cannot be judged on CRONUS, because its listings have no declarations.
2. **Types of expressions** (TYP-030 to 051): *done* (`expression-types.ts`, `type-rules.ts`), and SEM-005 to 007 are measured on them (`type-problems.ts`); only 007 is shown (OQ-15). `product-types` takes the types of variables from CRONUS's compiled C#: in 55,587 functions both types are known for 435,408 of 466,441 pairs that have to go together (93 of 100), and none is called impossible. The pairs are those of assignments, conditions, operators, comparisons, `IN`, `CASE`, `FOR`, indexes, and arguments of the user's functions. The first run gave 156 false ones; behind them were two conversions that the rules lacked (TYP-034, TYP-035), arrays of several dimensions, and a wrong type in the catalog. What this does **not** show: the exact result of an operator, only its group; `EXIT(value)`, which comes with SEM-010; arguments of platform functions, which are not checked.
3. **Errors**: *built* (D2, D3, D14; `reported-problems.ts` has the list of what is shown). C/SIDE's own compiler messages (`fin.etx`) turned out to prove most of these rules, so SEM-007 is shown as well, and SEM-017 is new. Not shown, because nothing proves that C/SIDE rejects it: two functions of one name (DCL-022), and assigning to a function with other than one parameter (EXP-026). `problem-search.ts` looks for these errors 0.3 s after the last key, in slices, once the workspace is read; what it found before moves with the text. A statement with a syntax error gets no other error (F-DIA-1). Of D4, the rows for warnings wait for step 5.
4. **Without effect**: *built* (D5, D6; `unused-names.ts`, `unreachable-code.ts`; SEM-090 to 092). In 220 files 29 names are faded, each checked by a search for the word (one stands there again, as a field of the same name); nothing in the 55,587 functions of CRONUS stands behind a statement that ends them (`product-types`). The warnings that need the order of statements come with the others in step 5.
5. **Warnings and translations**: *built* (D13, and D4 for the rules that are shown; `call-problems.ts`, `translation-problems.ts`, `record-hints.ts`). `product-warnings` counts what each finds in CRONUS; the [table](../docs/language/10-compile-time-rules.md#how-often-microsoft-does-it) has the numbers. On: SEM-051, 053, 055, 056, 057, 072, and both checks of translations. Off until named in `cal.problems.on`: SEM-066, 073, 080 to 082. F-DIA-4 is built for tables and fields; keys are not, because no code names one. Option captions that do not fit are marked at the text only: hover does not show captions of options. The review found that hints were missed where a call had no record in front (`IF FINDFIRST THEN`), a false warning about options with inch marks, one about controls that show fewer options on purpose, and time that grew with the square of a function; all fixed.
6. **Rename**: *built* (D7, D8; `rename-edits.ts`, `rename-target.ts`, and in the server `rename.ts`). It binds every place that spells the old or the new name, before and after the change, and refuses if one of them would mean something else; so names that are taken, hidden or misread need no rules of their own. `corpus-rename` renames each of 14,560 variables, functions and fields in 220 real files (61,060 places), finds all of them again, and gets the same text on the way back. The extension opens each file in its own encoding first: without that, VS Code damages the letters of files that are not open, which `test-vscode` shows. Refused with a reason: parameters of publishers and subscribers (DCL-041), global variables that an event passes on (DCL-042), `WITHEVENTS` variables, objects that exist twice, files that use the name and have syntax errors, a field after which a query calls a column (OBJ-053), and files of 16 MB and more. Every use gets the spelling of the new name, also where the old one was written in another case. The review found a property that was not read as an expression (`IndentationColumnName`, PRP-056; `corpus-rename` cannot see such a gap, because it knows only the places that references know), columns of queries that lost their name, uses behind syntax errors that stayed without a word, and globals that got the name of a data item; all fixed.
   **Quick fixes**: *built* (D9; `features/fixes/`, and in the server `handlers/fixes.ts`). Two repair a problem that is shown: the semicolon before `ELSE`, and an unknown name, which becomes a similar one that can stand there, or a local variable where all its uses in the function agree on the type. Two are offered at the cursor without a problem: parentheses, only where the operators of the comparison itself cannot go together as written, and do so afterwards (EXP-001), and the parameters of a subscriber that does not fit its event (DCL-041, 042, 047). A subscriber of an integration event that only leaves parameters out is right, and is left alone. All but the semicolon are tried out on a copy first, and not offered if the function then has a new problem of any kind. Not offered either: anything with `NOT a = b`; a name that would hide something or be hidden (OQ-14); parameters whose loss would break the code, that may be globals of the publisher, that have comments between them, or whose publisher exists twice. The review found each of these: before, a fix could change what code means, or appear on correct code. `corpus-fixes` makes the mistakes in 220 real files and repairs them.
7. **Call hierarchy**: *built* (D10; `call-hierarchy.ts`, `source-of.ts` in the server). A function calls the events that it raises, and an event its subscribers; the attribute of a subscriber is no call. Callers outside of functions, in triggers, properties and handlers of .NET events (DCL-045), are shown as their object, which has no callees of its own there. An attribute never calls: neither that of a subscriber nor `HandlerFunctions`.
   **Lenses with numbers**: *built* (D11; `use-counts.ts`, `use-lenses.ts`). Above objects, functions and fields; all that are in view are counted in one search in the background, and the list is searched when somebody clicks. Tests compare every number with its list, also where an object stands in two files, and in a document without a file. A number stays until a file with C/AL changes on the disk, a changed document is closed, or a document that is in no file of the workspace is opened or closed, so it can be older than unsaved text. What nothing names is called *not named in this workspace*, with the reason why it may be used all the same (RES-031, RES-032); local functions have none. A file with more than 5,000 fields has no lenses above fields: 63,000 lenses took half a second and more to make and send. *Named only* (RES-030) is not told apart from used yet. Counting for one screen of a table took 67 s of processor time in 300 MB, and every save asks for it again; so the lenses are on at first, but count only up to 50 MB (behaviour 8).
   **Deleted objects**: *built* (D12; `deleted-objects.ts`). Two things count as a deletion: the editor reports that it has deleted the file, or a document is saved without an object that its file had since the document was opened. An object that was made and cut out again in one sitting is therefore not marked; otherwise a number saved in the middle of typing would be. Nor is one that is cut out and saved while files are being read, as at the start, during a branch switch, or right after saving a large file: what is known of the file then may be old. Nothing is concluded from a text with a damaged header either. The first version guessed from differences between text and file; the review found that it marked after branch switches and while a number was typed, and missed real deletions. Files that only go from the disk mark nothing. Marks move with the text. Every C/AL file that changes while something is marked is a new search of the workspace, which waits for the one that runs.
   **Test code**: *built* (F-TST-2; `test-code.ts`). An object is test code by its subtype, by the number range of Microsoft's test toolkit, or by the tag `Test`; a project adds its own ranges and tags (`cal.tests`). Of what is normal there (OBJ-066), two checks exist: `commit-in-loop` and `untranslated-name` are silent in test code. The others of OBJ-066 are not built.
8. D15: *met*: p95 66 to 85 ms with 1,000 problems shown, 5 ms with none. D16 with C/SIDE: open.

## Decided by the owner, on 2026-12-28

| Question | Decision |
| --- | --- |
| Who can import files into C/SIDE for D16? | build everything else first; mark rename as a preview until D16 is done |
| Do the P3 requirements belong here? | no: they wait until milestone 5 is finished, except F-DIA-4, which is nearly free, because obsolete fields are known already |
| Which warnings are on at first? | those that CRONUS never or hardly triggers: SEM-051, 053, 055, 056, 072; and SEM-057, whose findings there are real mistakes. The hints of the same table are off |
