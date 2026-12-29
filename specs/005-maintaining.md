# 005 Maintaining

Milestone 5. **Draft of 2026-12-30: nothing is built until the owner has decided the [questions](#for-the-owner-to-decide).** Follows [004](004-checking.md). Answers questions about the whole project: what is never used, what is not translated, what a test names, what is wrong in the menus.

**Requirements:** F-USE-1, F-USE-2, F-USE-3, F-TRN-1, F-TST-1, F-WSP-10.
**Only if time allows (P3):** F-TRN-4, F-TST-3, F-WSP-9.
**Rules:** `RES-030` to `033`, `RES-020`, `DCL-010` to `016`, `DCL-032`, `PRP-053`, `OBJ-061`, `OBJ-062`, `OBJ-064`, `OBJ-070` to `072`, `OBJ-080`, `OBJ-081`, and those that [step 1](#work-order) adds.

## Behaviour

1. **A report runs only when somebody asks for it.** It shows its progress and can be stopped (Q-PER-4). Nothing is marked in the code: what is reported here is work to plan, not a mistake.
2. **One place for all reports:** a view *C/AL Reports* with one tree for each. A click opens the place. A report can be saved as a table (CSV), to be sorted or handed on.
3. **A report says how far it can be trusted**, above its results: how many files it read, which it could not read, and what no export shows (RES-032). It says when files have changed since.
4. **Only ours.** With `cal.numberRanges` set, only our objects are listed, and our fields in the tables of others (F-WSP-12). All files are searched for uses all the same.
5. **Three states, each with its reason** (RES-030, RES-031): *not named*, *named only*, *used*. What the platform runs is not listed as unused, but can be shown with the reason why it was kept. The lens above an object uses the same function (Q-COR-5), so it tells *named only* apart from now on.
6. **What only names itself is not used:** a function that calls only itself, a table that only its own code names.
7. **In doubt it is used** (RES-033). A name that stands in a file with syntax errors or gaps is *unknown*, not unused (Q-COR-6). So is everything when a file could not be read.
8. **Nothing offers to delete** (F-USE-3).
9. **Missing translations are off** until `cal.translations.languages` names the languages (F-TRN-1). Texts without a letter, such as `%1`, and those that a note calls `{Locked}` need none (DCL-016).
10. **A test that names something does not prove that it is tested.** The list says *names*, never *covers*. It follows libraries as long as they are test code (OBJ-064), and says which way it went.
11. **Menus are judged as one**, all layers merged in the order of their numbers (OBJ-071, OBJ-072). A missing object is a problem only in a complete workspace (OBJ-081). What a menu names is used.
12. **The index no longer belongs to the server.** It moves with the search into a package of its own that knows neither the editor nor its protocol, so that the command line of milestone 6 can use it ([ADR 0006](../docs/decisions/0006-code-rules.md)).

## Acceptance

| # | Given | Then |
| --- | --- | --- |
| E1 | a project with one object, field, key and function in each state, and one for each reason of RES-031 | each is in its state, with its reason |
| E2 | a field that is used once, in turn at each place of RES-020 | never listed |
| E3 | a function that calls only itself; a variable of a codeunit that is never run; the same variable passed to a function | not named; the codeunit is named only; used |
| E4 | a word in a file with a syntax error; a file that cannot be read | *unknown*, and the report says why |
| E5 | `50000..99999`, `<>0`, `18\|36`, a type, a part of a name, a state | only what fits, as in a filter of NAV |
| E6 | number ranges set | nothing of others is listed; uses in their objects count |
| E7 | everything called *not named* in 220 real files | a search for the word finds it nowhere else, or each further place has an explanation (new check `corpus-unused`) |
| E8 | every field and function that NAV's compiled C# uses in CRONUS (local) | none is called *not named* or *named only* |
| E9 | 290 MB in 10,000 files, and in one file | the report of unused things in under 60 s and 2 GB; one key meanwhile 100 ms at p95; stopped within a second |
| E10 | texts with and without `DEU`, a text `%1`, a `{Locked}` note, a long text on several lines | exactly the texts that lack it |
| E11 | a function named by a test, by a library that a test uses, by a library that no test uses, and by ordinary code | the first two, with the way there |
| E12 | three menu layers: a missing object, a change to an unknown node, a deleted node that another one points to | one problem each, and for the last what has to be repaired |
| E13 | lens and report about the same thing | the same answer |
| E14 | the new package | depends on neither `vscode` nor `vscode-languageserver`; every test and measurement of milestones 2 to 4 gives what it gave before |

E9 is a target. What we know: binding names takes a second of processor time for every 4 MB, so about 75 s for 290 MB, on three threads some 25 s. Step 3 measures it before anything is built on it.

## What is not proven

| What | Why | What we do |
| --- | --- | --- |
| how a menu is written as text (OBJ-070 to 072, all `[OBS]`) | no export of one is in our hands. CRONUS has its menu only as metadata: 1,542 entries that run an object, in one layer, already merged | read it as described; what is not understood is said, not guessed. The targets in the metadata check only that objects are found |
| that a key is never used | code names fields, not keys, and SQL Server may use a key that no code asks for | *no code sorts by it*, never *unused*; the primary key is not listed |
| that a field is never used | `TRANSFERFIELDS` copies by number, `RecordRef` and web services read any field | said above the report; fields of a table with `TRANSFERFIELDS` get that reason |

## Not in this milestone

Code rules, baseline, command line and reports for build servers (milestone 6). Test coverage: that needs a running NAV. Chains, where something is used only by things that are unused themselves: each round of cleaning up shows the next ones.

The P3 requirements that [004](004-checking.md) left out, except F-WSP-9, stay out: F-NAV-9, F-CMP-8, F-INL-7, F-INL-8, F-EDT-4, F-WSP-7.

## Work order

1. **Rules first**, with evidence and cases: what counts as a use of a key; how `TRANSFERFIELDS` pairs fields; which properties hold texts in several languages; in which order the languages stand. `conformance-check` enforces this spec from then on.
2. **Move the index and the search** out of the server (E14). Nothing changes for the user, and all checks and speed measurements run before and after.
3. **One pass over everything:** each thread binds every file once and returns, for each thing, how often and in which way it is named. Measured first (E9).
4. **Unused things:** states, reasons and filter (E1 to E8, E13), then `corpus-unused` and the comparison with C#. Then the view.
5. **Translations** (E10).
6. **Tests by name** (E11).
7. **Menus** (E12).
8. P3, as far as decided. Then the audit.

Each step is reviewed before the next begins.

## For the owner to decide

| # | Question | Suggestion |
| :-: | --- | --- |
| 1 | Is there a **developer licence** for NAV 2018 (`.flf`) that we may use on this computer? | It would settle the most. `finsql` already runs in a container of the owner's project `nav18-linux-container-builder`, but Microsoft's demo licence refuses to import and export text. With one we could prove how menus are written, that edited files compile (D16), and most [open questions](../docs/language/open-questions.md). Without one, menus come last, and are marked as a preview |
| 2 | Where do the reports appear? | a tree view beside the files, with a filter, and saving as CSV. A web page inside VS Code could show a sortable table, but is more work and follows themes and keyboard less well |
| 3 | Should keys be in the list? | yes, but as a list of their own with the words *no code sorts by it*, because it says less than the others |
| 4 | The menu tree (F-WSP-9, P3)? | yes, if menus are proven: the problems need the merged tree anyway |
| 5 | Quick fix for a missing language, new test function (F-TRN-4, F-TST-3, both P3)? | the first yes, it is small. The second later: snippets for tests and handlers exist already |
