# 002 Meaning

Milestone 2. In progress since 2026-12-28. Knows what every name and number stands for, across the workspace, and shows it.

**Requirements:** F-HL-2, F-HOV-1 to 5, F-HOV-7, F-NAV-1, F-NAV-5, F-NAV-7, F-INL-1, F-INL-4, F-WSP-4, F-WSP-6, F-WSP-8, Q-COR-5, Q-PER-2 (hover and definition) to 5, Q-USE-1.
**Rules:** `RES-001` to `005`, `RES-010` to `015`, `RES-022` to `024`, `TYP-010` to `021`, `EXP-030` to `034`, `EXP-040` to `044`, `STM-030`, `OBJ-001` to `003`, `OBJ-015`, `OBJ-030`, `OBJ-032`, `OBJ-036`, `OBJ-040`, `OBJ-050`, `OBJ-052`, `OBJ-080` to `082`, and the four that waited in [001](001-syntax.md#rules-that-wait): `DCL-001`, `DCL-003`, `PRP-032`, `PRP-052`.

## Behaviour

1. **Two passes.** The first reads each file for what it declares: objects, fields, functions, controls, variables. The second gives meaning to names, and only in the file somebody asks about.
2. **One answer per question.** Hover, definition, colours and hints call the same function: *what is at this position?*
3. **Three results, never two:** found, *unknown* and *not a member*. Where the table is missing, everything that depends on it is unknown (RES-004). Nothing is reported as an error in this milestone.
4. **Every binding says why:** local, `WITH`, implicit record, global, platform. Hover shows the reason, and what the name hides.
5. **Where the evidence is open, both are shown:** [OQ-14, OQ-18 and OQ-20](../docs/language/open-questions.md) stay open until somebody has C/SIDE.
6. **Objects are found by type and id, and by type and name** (OBJ-080). Two files with the same object: both are offered, and unsaved text wins over the file.
7. **The index never delays a key.** It runs apart from the server's answers, shows its progress, and can be stopped. Until it is ready, answers say that they are incomplete.
8. **System tables come from the catalog** (OBJ-015), marked as belonging to the platform.
9. **Hover text is ours.** Microsoft's topics are linked, not copied.

## Acceptance

| # | Given | Then |
| --- | --- | --- |
| B1 | the cursor on `18` or `Record` in `Cust@1000 : Record 18` | hover names table Customer; definition opens it; the hint shows *Customer* |
| B2 | `Rec.Code`, `Rec."Code"`, and `Code` in the table, on its page and in a codeunit with `TableNo` | the same field from each place |
| B3 | a local, a field of the `WITH` record and a global of one name | bound in the order of RES-001; hover names what is hidden, and shows both where OQ-14 is open |
| B4 | `X.SETRANGE(Name,Name)` with a parameter `Name` | the first is the field of `X`, the second the parameter |
| B5 | a name inside a `CalcFormula`, `TableRelation`, `SubPageLink` or view | the field of the right table, each side of a link on its own |
| B6 | a table that is not in the workspace | hover says so; no jump, no colour as an error, no message |
| B7 | `Kind::Location` beside `DATABASE::Location` | an option member, and a table |
| B8 | `ERROR(Text001,Name)` | the hint shows the text; hover shows all languages and the translator's note |
| B9 | a platform function | its signature, our description, what ignoring its result does (EXP-023), and a link |
| B10 | `t18`, `cod80` or a part of a name in the symbol search, and *Go to object* | the object, by number and by name |
| B11 | every name in `cal-open-library` and the public projects | found or unknown, never *not a member*; the number of unknown names is published |
| B12 | fields in CRONUS code, compared with the field numbers in its compiled C# (local) | the same field every time |
| B13 | 300 MB in 9,000 or more files, made from `cal-open-library` | first index under 15 s, memory under 1.5 GB (Q-PER-3); a key still within 100 ms meanwhile |
| B14 | hover and definition with the index ready | 50 ms at p95 through the packaged server (Q-PER-2) |
| B15 | each hint and colour setting switched off | only that one disappears (Q-USE-1) |

The cases under *Names and references* in the [conformance list](../conformance/README.md#names-and-references) pass as well, apart from those about finding all references or unused code: `RES-020`, `RES-030`, `RES-031`, `OBJ-034`.

## Not in this milestone

Find all references, completion and signatures (milestone 3), an index that survives a restart (F-WSP-5, milestone 3), errors about names or types (milestone 4). Members of .NET types stay unknown (RES-013).

## Work order

1. **Measure first:** *done.* 290 MB in 10,000 files with 672,300 functions: 9.6 s with one thread, 6.0 s with two workers, 3.9 s and 982 MB with three. TypeScript is fast enough; use up to three workers.
2. **Try B12:** *done*, on all of CRONUS (`product-binding`). In 55,587 functions the binder finds each of the 161,235 fields that NAV's compiler used, and claims no other. What this does **not** show: 2,343 functions, empty or with a name that occurs twice; 1,568 of 13,194 fields before `::`, which the compiler drops; anything but fields; the order `WITH` before locals (OQ-14); and `scopes.ts`, because the check builds its scopes from the compiled code.
3. Declarations of one object, and the scopes in it: *done* (`scopes.ts`). B11 holds for code and expressions in `cal-open-library` (`corpus-names`), and the cases cover each kind of object.
4. The index, with files that change, and progress: *done* (`packages/server/src/index.ts`, `worker.ts`). Through the packaged server (`speed-index`), 290 MB take 4.6 s and 1,059 MB as 10,000 files, 10.9 s and 1,238 MB as one file; a key meanwhile takes at most 33 ms. Links and names that begin with a dot are left out. Not settled: one encoding setting counts for all folders, and names that differ only in upper and lower case are two files.
5. Names in formulas, relations, links and views: *done* (`values.ts`), compared with CRONUS's metadata.
6. Hover, definition, symbol search, *Go to Object*: *done* (`names.test.ts`, and in VS Code).
7. Colours, hints, occurrences: *done* (`looks.test.ts`). Each hint has its own setting; colours and occurrences use VS Code's own, `editor.semanticHighlighting.enabled` and `editor.occurrencesHighlight`. Locals and globals have the same standard type, so themes show them alike; the modifier `global` lets a user tell them apart. Members of two options with the same list count as one.
8. B13 and B14: *done*, numbers in the [status](../docs/status.md#measured).

## Decided by the owner, on 2026-12-28

- F-NAV-5 (occurrences, matching `BEGIN`/`END`) stays in this milestone and is built last. It can move to milestone 3.
- Hints that are on by default: object names (F-INL-1) and text constants (F-INL-4). All others are off.

## For the owner to decide

| Question | Suggestion |
| --- | --- |
| Is milestone 1 released before milestone 2 is built? | yes, as a preview: real files from users are the only cure for [roadblock 2](../docs/roadblocks.md). It needs the publisher account, the public repository, and the rights to `[OBS]` rules settled |
