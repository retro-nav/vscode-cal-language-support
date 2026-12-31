# Status and handover

State on 2026-12-31: milestone 1 (syntax) is merged into `main`. The first [releases](https://github.com/retro-nav/vscode-cal-language-support/releases) are on GitHub; the extension is on the [Marketplace](https://marketplace.visualstudio.com/items?itemName=retro-nav.cal-language) since then. Milestones 2 and 3 are merged into `main` too: all steps of [milestone 2](../specs/002-meaning.md#work-order) (meaning) are built, and so are those of [milestone 3](../specs/003-writing.md#work-order) (writing). Both are audited and ready. [Milestone 4](../specs/004-checking.md#work-order) is merged as well and [audited](#audit-of-milestone-4): ready, but for the import into C/SIDE. [Milestone 5](../specs/005-project-checks.md#work-order) is built and [audited](#audit-of-milestone-5). [Milestone 6](../specs/006-unused-and-untranslated.md#work-order) is built and [audited](#audit-of-milestone-6); both are merged into `main` (pull request 5), where the pipeline is green on Linux, Windows and Mac. The spec of [milestone 7](../specs/007-rule-sets.md) is decided; its rules, families and [page of rules](rules.md) are built, [audited](#audit-of-milestone-7) and merged into `main` (pull request 6). The owner decided on 2026-12-29 that code rules follow in milestones 5 to 7, and that the first release comes after milestone 7. Read this first when resuming; update it when something here changes.

## What we are building

A free, open-source VS Code extension and language server for C/AL in NAV 2018, called *C/AL Language for Dynamics NAV* (`cal-language`). Language understanding comes first, editor features second.

## What exists

| Area | Where | State |
| --- | --- | --- |
| Language rules with evidence | [`docs/language/`](language/README.md) | 10 chapters; the reasons in [why.md](language/why.md) |
| Platform data | [`catalog/`](../catalog/README.md) | generated: 604 functions, 265 properties, 104 system tables and more |
| Requirements | [`specs/product.md`](../specs/product.md) | seven milestones; in detail so far: [001](../specs/001-syntax.md), [002](../specs/002-meaning.md), [003](../specs/003-writing.md), [004](../specs/004-checking.md), [005](../specs/005-project-checks.md), [006](../specs/006-unused-and-untranslated.md), [007](../specs/007-rule-sets.md) |
| Extension | `packages/core` (parser), `packages/workspace` (index, search, and checking whole projects), `packages/server`, `packages/client` | colours, outline, folding, selection, syntax errors, errors that depend on what names mean, encodings, hover, definition, symbol search, *Go to Object*, hints, occurrences, references, events, completion (code, declarations, properties), signatures, report layouts, record calls, number ranges; tested as a package in VS Code |
| Meaning of names | `packages/core/src`: `declarations/` (what objects declare), `meaning/scopes/` (what each piece of code sees), `meaning/binding/` (code and properties); `meaning/meanings.ts` answers for all features | code, expressions, formulas, relations, links and views; arguments of attributes too |
| Index of the workspace | `packages/workspace/src/` | reads in threads, several of them in one large file; follows files and folders; unsaved text wins; `cache.ts` keeps what it found for the next session |
| Code rules | `packages/core/src/features/rules/` (the file, and where a rule counts), `features/rules/code-rules.ts` (their list, with everything that is special about one of them); what belongs to the language is in `features/checks`, which may not import them; both meet in `features/reported` | 39 rules in eight families, one with a limit, off without `cal-rules.yaml` ([005](../specs/005-project-checks.md#the-rule-file)). `project-settings.ts` there describes and changes the file, for the command *Project Settings* ([007](../specs/007-rule-sets.md#changing-the-file-from-a-list)) |
| Descriptions for users | [extension page](../packages/client/README.md), [all features](features.md), [rules](rules.md), [cal-check](cal-check.md) | a new feature goes into `features.md`; the extension page stays short ([why](research/readme.md)). Its recordings show, in VS Code and on the Marketplace, only once the repository is public: VS Code takes pictures of an extension page from `https` addresses alone, never from the package, and GitHub answers 404 for a private repository. Tried in the container on 2026-12-31: with the address reachable all five show |
| Unused code | `packages/core/src/features/unused/`, `session/unused-search.ts` and `unused-after-check.ts` in the server, `unused-view.ts` in the client | three rules, and a list with a filter ([006](../specs/006-unused-and-untranslated.md)) |
| Baseline | `packages/core/src/features/baseline/` | what a project accepts is known by object, place, rule and code; open documents leave it out |
| Command line | `packages/check/` | `cal-check` checks a project by its rule file and baseline, and writes six kinds of [reports](cal-check.md); delivered as an image |
| Requests of the editor | `packages/server/src`: `session/`, and one module per group of requests in `handlers/`; `protocol.ts` has our own messages with their types | the parts in `session/` know `workbench.ts`, and `session.ts` puts them together ([ADR 0001](decisions/0001-implementation-language.md)); the client takes the types from `@cal/server/protocol` |
| Test cases | [`conformance/`](../conformance/README.md) | 353 cases written; `conformance-check` fails when a rule named in the specs of milestones 1 to 7 has none, unless the spec says why |
| Ways of working | [`AGENTS.md`](../AGENTS.md#ways-of-working), `.claude/` | 2 agents, 5 skills, permission rules; `conformance-check` checks cases and looks for copied code |
| Other tools and lessons | [`docs/research/`](research/tooling-inventory.md) | features, comparison with other languages, engineering lessons |
| Risks | [roadblocks.md](roadblocks.md) | 14, worst first |

## Decided

| Decision | Reason in short | Details |
| --- | --- | --- |
| TypeScript, hand-written parser, core free of VS Code | one package for all systems; fast enough in the lexer test | [ADR 0001](decisions/0001-implementation-language.md) |
| Everything in Docker | project requirement | [ADR 0003](decisions/0003-docker-only-toolchain.md) |
| No code or tests from other C/AL tools | independent work | [ADR 0004](decisions/0004-provenance.md) |
| AGPL 3.0 or later | anyone may use it, also at work; products built from it must be open source | [ADR 0005](decisions/0005-licence.md) |
| No paid version, sponsor link only | owner's choice | |
| When sources disagree, CRONUS decides | it shows what NAV's compiler really did | [evidence](language/README.md#cronus-decides) |
| Written specs for the language, light ones for features | C/AL no longer changes, and mistakes in it are silent | [`specs/`](../specs/README.md) |
| Oldest VS Code is 1.100 | the first in which an extension can see and choose a file's encoding | [001](../specs/001-syntax.md) |
| Repository `retro-nav/vscode-cal-language-support` | the owner's organisation; commits carry the owner's own e-mail address, by the owner's choice | |
| Formatter and strict lint limits for our own code | functions of at most 60 lines, 4 parameters and a complexity of 15; no nested conditional expressions, no unchecked `!` | `biome.json`; `format` applies what can be applied |
| One codebase, two products: the extension, and `cal-check` in a container for build servers. No second extension, no npm package | one parser and one index; both find the same | [ADR 0006](decisions/0006-code-rules.md) |
| Code rules are an optional layer, off without the project's rule file; milestones 5 to 7 | taste mixed with errors costs trust | [ADR 0006](decisions/0006-code-rules.md) |

## Open

| Question | Needed before | Suggestion |
| --- | --- | --- |
| Speed on a quiet computer: the limits were last missed while other programs ran ([milestone 6](#audit-of-milestone-6), [7](#audit-of-milestone-7)), and again on 2026-12-31 beside three NAV servers that used 2.3 cores: one key until its problems are shown took 60 ms, p95 118 ms (budget 100), outline and folding 139 ms | the first release | run `speed-server` with nothing else running |
| A full export of NAV as text, which Q-COR-1 asks for; queries and menus were read only in our own examples ([roadblock 2](roadblocks.md)) | the first release | publish without it, and ask users for files that are read wrongly |
| Place of the image | publishing `cal-check` | decided: `ghcr.io/retro-nav/cal-check`, with the version of the extension; how is in [releasing](releasing.md). The first release is `2026.1231.1739`. The package is public since 2026-12-31 |
| A developer licence for NAV 2018; the owner has none. Windows is not needed: `finsql` runs in a container of the owner's project `nav18-linux-container-builder`, where Microsoft's demo licence compiles, but refuses to import and export text (measured there, 2026-12-29) | milestone 4 | settles most of the 19 [open questions](language/open-questions.md) and tests edited files |

## Measured

On 2026-12-28, in Docker on the owner's Mac. Q-PER in [product.md](../specs/product.md#quality-requirements) has the budgets.

| What | Result |
| --- | --- |
| `cal-open-library` (125 files) and NAV 2018's own exports (41) | no error, no gap, printed back byte for byte |
| All code in CRONUS: 4,656 objects, 21.9 million characters | no error, no gap, about 1 s |
| 118,099 property values rebuilt from CRONUS's metadata | all read as the metadata says |
| 54 files from 10 public projects, two reports and an XMLport among them | no error, no gap |
| Fields in the code of CRONUS, compared with its compiled C# (`product-binding`) | 55,587 functions, 161,235 fields, no difference. [What it cannot see](../specs/002-meaning.md#work-order): 2,343 functions, some fields before `::`, everything but fields |
| Semantic checks on compiled code: unknown names, names given twice, numbers of arguments | none of 254,104 calls in CRONUS is wrong, and none of 35 reaches another function of the same name than NAV's compiler chose (`product-binding`); none in `cal-open-library`, 54 public files and NAV's 41 exports (`corpus-problems`), except one real mistake in Microsoft's test codeunit 146038 |
| Pairs of types that have to go together in the code of CRONUS: assignments, conditions, operators, comparisons, arguments (`product-types`) | both types known for 435,408 of 466,441 pairs, and none that we call impossible. None in the files of `corpus-problems` either |
| Checks of functions: `EXIT(value)`, publishers, subscribers, try functions, sizes of arrays | none fires in 220 files with full declarations (`corpus-problems`, run a second time with the folders `corpus/public` and `corpus/nav-exports`). In CRONUS no function or trigger without a return value has `EXIT(value)` (counted in its listings; the rest is not visible there) |
| Warnings about calls and translations (`product-warnings`, `corpus-problems`) | the four about calls that fail or mislead (SEM-051, 053, 055, 056) never fire in the 55,587 functions of CRONUS, among 39,672 calls that were judged; `FIELDNAME` in a message fires 9 times. A placeholder without a value (SEM-057, a warning by the owner's decision) fires 25 times, as far as looked at on real mistakes. In 220 files one warning, about a Spanish text that belongs to another message. [All counts](language/10-compile-time-rules.md#how-often-microsoft-does-it) |
| Rename of each of 14,560 variables, functions and fields in 220 real files, 61,060 places (`corpus-rename`, run a second time with the folders `corpus/public` and `corpus/nav-exports`) | every use that references know is found again, and the way back gives the same text, but for the case of letters and quotes that were not needed. CRONUS is not in it: its code has no declarations |
| Quick fixes: mistakes made in 220 real files, up to 10 of each kind in a file, and repaired (`corpus-fixes`, run a second time with the folders `corpus/public` and `corpus/nav-exports`) | the same text again for 204 semicolons, 104 conditions without parentheses (5 more were offered nothing), and 6 subscribers; the events of 9 others are not in the files. Of 1,386 misspelt names, the right one was among up to three offers for 1,363. 177 variables that were renamed in a whole function were declared again with a type that fits all uses there; for 1,511 no type was certain, and none was offered. Nothing was offered for 549 comparisons and 15 subscribers as they are |
| Without effect: locals and parameters that nothing names; code behind a statement that always ends the function | 29 names in 220 files, each checked by a search for the word (one stands there again, as a field of the same name); no such code in the 55,587 functions of CRONUS |
| 36,942 names in the formulas and relations of CRONUS, compared with the field numbers in its metadata (`corpus-properties`) | no difference |
| 92,933 names in `cal-open-library`, 54 public files and NAV's 41 exports | none wrongly "not there"; about 1 in 6 unknown, mostly because the table or object is not in the folder |
| Completion in an object of 3.5 MB, directly after a key | p95 23 ms on a busy computer; budget 100 (Q-PER-2) |
| Completion with the cursor before 61,167 names of real C/AL (`corpus-completion`) | each name is among the proposals |
| The same for 1,413 properties and for 482 names in formulas, views, links and permissions of `cal-open-library` and our cases; 4,109 and 516 in public files and NAV's exports | each name is offered, and choosing the one that stands there changes nothing, with the cursor before, in and behind it. Of the properties all but these are offered: 15 properties that our own cases put where C/SIDE does not, and one `LookupFormID` of NAV 2009 in a public file |
| Expressions of report layouts in CRONUS (`corpus-properties`) | 31,630 `Fields!` and 1,525 `Parameters!` in 374 reports, all lead to a column or label |
| First index through the packaged server (`speed-index`): 290 MB in 10,000 files; in one file | 4.6 to 5.7 s; 10.9 to 14.1 s; at most 1,240 MB; budget 15 s, 1.5 GB (Q-PER-3). One file is close to the limit: with other programs using six of eight cores it took 17.8 to 34 s |
| The same again from the cache, somebody typing meanwhile | within the budget of 3 s in the run that met every budget; one file 1.8 s. On a very busy computer 3.7 to 4.1 s and 3.1 to 4.6 s |
| What nothing uses in 315 MB, with 571,640 unused things in the generated files (`speed-index`, `speed-check`) | in the editor 21 s more in the background, after a check of 38 s; a key meanwhile p95 25 ms, but one waits 7 s at the end, when all are compared and sent; at most 3.8 GB. In `cal-check` 1 to 10 % more processor time, at most 1.7 GB in 10,000 files and 2.8 GB in one. Target a quarter more time (G15) |
| All of 315 MB checked: `speed-check`, 10,000 files and one; `speed-index`, in the editor | 49 to 95 s and 43 to 76 s, at most 1.4 and 2.4 GB; in the editor 50 to 88 s, 3.4 GB, a key meanwhile p95 17 to 53 ms, stopped after 0.1 to 0.2 s. Always with other programs running, and with a million findings, after which one key waits 2 to 5 s. Target 60 s and 2 GB (E14) |
| Uses of a word in one file of 300 MB (`speed-index`) | up to 1.8 GB while searching, in 10,000 files 1.5 GB. The budget of 1.5 GB is about the index |
| Somebody typing in an object of 3.5 MB with 12,289 errors, while uses are searched in 300 MB (`speed-index`) | p95 18 to 52 ms in four runs; budget 100 (Q-PER-4). Before only 1,000 problems were sent: 63 to 408 ms, and 0.5 GB more memory |
| 40 lenses of a table counted in 48 MB (`speed-index`) | 2.7 to 3.4 s, 11 to 12 s of processor time; a key meanwhile p95 20 to 31 ms. In 300 MB, measured once before the limit: 67 s of processor time |
| One key while one file of 300 MB comes from the cache (`speed-index`) | 7 to 16 ms in two of four runs; in the others one key waited 113 and 153 ms, and the check fails. What one file declares enters the index in one step. In 10,000 files at most 11 ms |
| Hover and definition in an object of 3.5 MB (`speed-server`) | p95 1 ms; directly after a key 11 to 17 ms; in a table with 3,276 fields, after a key in the name of one, 21 and 31 ms; hover in code after a key 39 ms; budget 50 (Q-PER-2). On a very busy computer up to 151 ms. With all six hints switched on, old and new build run at the same moment were equally fast, but the computer was too busy for the absolute numbers |
| Colours and hints of one screen; occurrences | p95 1 ms; 20 ms. Directly after a key 9 to 33 ms |
| One key in an object of 3.5 MB meanwhile | p95 4 to 16 ms, longest 60 ms, once 184 ms; budget 100 (Q-PER-4) |
| One key in an object of 3.5 MB, through the packaged server until its problems are shown (`speed-server`) | with 1,000 problems shown p95 66 to 85 ms, with none 3 to 5 ms; budget 100 (Q-PER-1). Outline and folding, asked for at the same moment, are part of it |
| One key while the server searches that whole object for problems of meaning | p95 22 ms. The search begins 0.3 s after the last key and takes 1 s for 3.5 MB |
| The same in a table with fields of 1.2 MB: name of a field; caption, property, documentation | p95 27 to 35 ms; 3 to 7 ms |
| Replace All, 3,276 changes at once | 133 to 159 ms |
| Opening a comment there | p95 10 to 19 ms |
| Outline and folding after a key | p95 64 to 110 ms |
| The parser alone (`speed`) | p95 4 to 37 ms, the name of a field up to 98 ms; 640 of 640 edits at random places read only a part |
| Reading the whole object | 130 to 310 ms |

After an edit, only a part is read again. On the final code this gave the same tree as reading everything in 1.09 million partial reads after random edits, most of them in random fragments. Earlier runs had missed faults that two reviews found; their examples are in `edits.test.ts`. Still read in full:

- the header of an object, the words that begin a section, the first line of the documentation;
- more than eight changes at once, as from Replace All or many cursors;
- every key in an object with more than eight comments like `{ a { b }` (LEX-042): 0.2 to 0.5 s at 3.5 MB. None of 220 real files has one.

## Audit of milestone 1

On 2026-12-28, by `/cal-milestone`, for the second time: **ready**, once CI has passed on the commits made since `1f84e65`.

The first audit found four blockers: Q-PER-1 missed through the server, rules without a case, requirements without a test, and CI that had never run. All are removed. The second audit had the reading in parts reviewed again, and that found more, all fixed with tests:

| Found | Kind of file | Now |
| --- | --- | --- |
| a `{` above a line with many `[…]` made the server hang (Q-COR-3) | damaged | read in under 1 ms |
| Replace All read everything once for each change: 5 to 7 s for 300 fields | valid | 3,276 changes in about 0.15 s |
| a key in the name of a field, a one-line property or the documentation read everything, over 100 ms (A11) | valid | only the section or the documentation is read |
| five situations in which the partial tree was wrong | damaged | the same tree as a full read |
| repeated damage made reading quadratic, up to 17 s | damaged | under a second |

Accepted, or for the owner to decide:

- Queries and menus: their layout was tested only with our own examples; reports and XMLports hardly more ([roadblock 2](roadblocks.md)). No full NAV export was available, which Q-COR-1 asks for before a release.
- The links in diagnostics led to a private repository; it is public since 2026-12-31.
- Some planned cases cover only part of their row; the [list](../conformance/README.md#written-but-not-the-whole-row) says which.
- The fixes made after the second review were tested, with that review's own programs too, but not reviewed again.
- F-REF-2: the only edit so far adds a variable, and its `@` number is tested (DCL-004, `completion-declarations.test.ts`).
- `textConstant` in the core is used only by the cases; hover and hints use it since milestone 2.

## Audit of milestones 2 and 3

On 2026-12-28, for the second time: **both are ready**. All rules in their scope have a case or a reason, and every check passes, CRONUS included.

The speed budgets hold: one run of `speed-server` and one of `speed-index` on the final code met every one of them, while other programs were running. Such programs only add time, so a pass counts, and a failure on a busy computer says nothing. Later runs, with six of eight cores taken, failed.

What this audit found, and what was done:

| Found | Now |
| --- | --- |
| nothing tested that `Code20` is not object 20 when hovering (OBJ-082), nor every column of `Record 18` (F-NAV-1) | two tests; both passed at once |
| CI did not run `corpus-completion`, which proves C17 | it does |
| documents said that hints for parameters are on by default, and that three rules wait for milestone 2 | corrected |

Open, and accepted unless the owner says otherwise:

- Searching for uses in one file of 300 MB takes up to 1.8 GB.
- After the audit's reviews, the whole code was refactored. Every check gave the same results before and after, but nobody reviewed the refactoring independently.
- CI has not run on the commits since the last push.

### The first audit

On the same day it said that neither was ready.

Milestone 2 is built, and each requirement has a named test. Two things blocked it:

1. **20 of its 54 rules have no conformance case**, which the [definition of done](../specs/README.md#definition-of-done) asks for: `RES-011`, `RES-012`, `TYP-010` to `019`, `TYP-021`, `EXP-034`, `EXP-041` to `044`, `OBJ-002`, `OBJ-081`. `conformance-check` did not say so, because it enforces only the rules of milestone 1; it should enforce those of 002 as well. **Done**: 21 cases, and the check enforces 002 and 003.
2. **Q-PER-2 and Q-PER-3 are not proven.** The computer was busy with other work (load 15 to 20 on 8 cores), and everything took two to four times as long as before: hover in a table after a key p95 130 to 150 ms (budget 50), the first index 19.8 s in 10,000 files and 37.3 s in one file (budget 15). Repeat `speed-server`, `speed-index` and `speed` on a quiet computer. Even then, hover in a table and the index of one file were close to their limits. **Done**: a key in the name of a field now takes 2 ms of processor time to read instead of 62, and its declarations 5 instead of 60; one large file is read by three threads.

Milestone 3 was in progress. What the audit missed is built since: type definition, record calls, properties, snippets for triggers, report layouts, number ranges, and the case for `OBJ-034`. The search for uses is tested for its progress and for being stopped (C16); while looking into it, a fault was found and removed: a key during the search gave an empty list without a word. `DCL-004` and `DCL-046` have only unit tests, and the spec says why.

An independent review of completion, signatures and hints found 13 defects. All are fixed; 12 have a test of their own. The fixes were not reviewed again. The worst:

| Found | Now |
| --- | --- |
| a table named with a letter outside a–z, such as `Länder Region`, made completion hang for ever (Q-COR-3) | no variable is offered for it |
| in `Record │23`, choosing *Customer* wrote `Record 1823`, another table | the whole word is replaced |
| local functions of other objects were offered (RES-011) | not offered |
| hints stated what hover calls uncertain (RES-004, OQ-14) | no hint there |

A second review, of everything built after the audit, found ten more. All are fixed, each with a test; the worst:

| Found | Now |
| --- | --- |
| a separator line of 40 slashes behind the cursor hung the server for seconds, a longer one for ever (Q-COR-3); it was in the first version of completion | 200 slashes take a few milliseconds |
| a file that changed while the cache was loaded got its old declarations back, and kept them (C14) | the cache is loaded first |
| choosing another name in a formula or view left the end of the old one behind, `SORTING(Document No. Type)`, or replaced what stood before `WHERE` | the parser says where a name ends; words have a range of their own |
| hover said that `SourceExpr` takes `TRUE` or `FALSE` | only conditions such as `Visible` do |
| names in the properties of a page of 2 MB took 0.7 to 2.4 s | 24 to 118 ms, on a very busy computer |

The same reviewer read the fixes four times and found 18 more faults, some in the fixes and some older, all fixed with tests too, except one that is accepted. The last round proved the fixes of the round before and found one small fault, a missing list behind the parenthesis of a name such as `Tide Filter (Net)`; its fix is tested, not reviewed. The worst: on an empty line behind a finished property nothing was offered, and one of the fixes changed the open document's tree, so that everything behind `SourceExpr=` was shifted until the next key.

Accepted: completion in an *empty* expression property, such as `SourceExpr=`, reads the whole object once more: about 0.2 s at 2 MB.

All descriptions of properties were compared with Microsoft's help in a review of their own; about 30 were corrected.

## Audit of milestone 4

On 2026-12-29: **ready, but for D16**, the import into C/SIDE, which nobody can do yet. By the owner's decision rename is marked as a preview until then. All rules in scope have a case or a reason, and every check over real code passes, CRONUS included.

| Found | Now |
| --- | --- |
| a key took up to 0.4 s in an object with thousands of errors, because all were sent again each time | at most 1,000 are sent, as many as VS Code shows |
| counting for one screen of lenses kept all cores busy for 20 s in 300 MB, again after each save | above 50 MB the lens is a link to the list |
| D15 was measured in a text without problems | with 1,000 |
| `conformance-check` did not look at the rules of this milestone; six had neither a case nor a reason | it does, and they have a reason |

Open, and accepted unless the owner says otherwise:

- The limit of 50 MB for lenses, and that *named only* (RES-030) is not told apart before milestone 6.
- SEM-005, 006, 009, 012 and 016 are not shown: nobody has proven that C/SIDE rejects such code.
- One key may wait up to 0.15 s at the start, when the whole export is one file.
- The corrections after the last review are tested, not reviewed again.
- CI has not run on the commits since the last push.

## Audit of milestone 5

On 2026-12-30: **ready**. The pipeline is green on Linux, Windows and Mac for `b9b6cc9` (E13), and GitHub shows the one known error of `cal-open-library` as an annotation (E11).

Each requirement (F-RUL-1 to 6, F-RUL-8) and each row of the [acceptance table](../specs/005-project-checks.md#acceptance) has a named test or a check in the pipeline, but for what stands under *Open*. All 18 rules in scope have a case or a reason. Every corpus and CRONUS check was run on `ff52cba`, `product-evidence` too: nothing wrong. After the corrections below, which touch no language rule, the tests and `corpus-check`, `corpus-editor`, `corpus-problems`, `check-image` and `test-vscode` were run again.

| Found | Now |
| --- | --- |
| `cal-check` called a project clean although a listed file could not be opened, because its name is no UTF-8 (Linux) | such files and folders are named, and the exit code is 2 |
| a C/AL file that vanished or changed during the check was not mentioned, and `--update` could remove its entries | it counts as not checked |
| one file that nobody can look at kept the news about all other changed files away from the editor | it does not |
| a first report was missing when the project could not be checked | every report is written at the start, as incomplete |
| "593 files could not be read" (seen by the owner): the server of the version before was still running after a new package was installed, and its search threads came from the new files | the message says that files could not be searched, and the output C/AL says why. Reloading the window repairs it |
| this document said that the speed was measured on the final code, which was not true | measured again, see below |

Tried by hand in VS Code, in the container, with `cal-open-library` and two tables of our own: colours, hover, references, completion, signatures, errors, a quick fix, the preview of a rename, the rule file, and the check of the whole project. All worked.

Speed, on `ff52cba` and `784c8e8`, with other programs using most of the computer (load 9 to 19 on 8 cores): no run met every limit of `speed-server` and `speed-index`. A key until its problems are shown took 84 and 97 ms at p95 in the best run (budget 100), the first index of 10,000 files 8.0 s, of one file 7.0 s (budget 15). Opening a comment, and outline and folding after a key, stayed over 100 ms (156 and 137 ms).

Open, and accepted unless the owner says otherwise:

- E14: 49 to 88 s and 1.4 to 3.4 GB instead of 60 s and 2 GB, with a million findings; in the editor one key waited up to 5 s at the end.
- GitLab and Azure DevOps: nobody has tried the reports there.
- On Windows a folder whose name ends with a dot or a blank may be skipped without a word: not tried.
- The corrections after the last review are tested, not reviewed again.
- One test of `rule-file.test.ts` (F-RUL-2, F-WSP-4) ran out of its 5 s once, with eight containers at work, and passed in every run since.

## Audit of milestone 6

On 2026-12-30: **ready**. The pipeline has since passed on Linux, Windows and Mac.

Each requirement (F-USE-1 to 3, F-TRN-1) and each row of the [acceptance table](../specs/006-unused-and-untranslated.md#acceptance) has a named test, a case or a check: G10 `corpus-unused`, G11 `product-binding`, G13 the cases of DCL-017, G15 `speed-check` and `speed-index`, G16 `corpus-editor`. All 29 rules in scope have a case or a reason. On the final code all tests, the corpus checks for problems, properties, names, fixes, unused code and the editor, the CRONUS checks `product-binding`, `product-types` and `product-evidence`, `test-vscode` and `check-image` found nothing wrong. `corpus-declarations`, `corpus-completion` and `corpus-rename` ran before the last corrections, which do not touch what they look at. `speed-index` ran before them too.

| Found | Now |
| --- | --- |
| nothing tested that the limits are named and that nothing offers to delete (F-USE-3) | two tests |
| a used function was called unused when a file with text before its first object arrived during the search, because that file was passed over | such a file ends the search as one that could not be read |
| a local function named only in a text constant was still faded; the case for it passed for another reason | the constant is read, and the case fails without that |
| the background search was lost when *accept* was refused, and nobody was told when it could not be finished | it goes on, and says so |
| what was found in a file that arrived during the search stayed after the file had changed or was deleted | it goes |

Speed, with programs of the owner using about six of eight cores: `speed-server` ended with an error in both runs, because one key until its problems are shown took 92 to 122 ms at p95, opening a comment 120 and 124 ms, outline and folding 145 and 161 ms (budget 100). The servers of milestones 5 and 6, run four times side by side, were equally fast, so milestone 6 has not slowed it down. In the audits of milestones 5 and 6 no run met every limit; it has to be measured again on a quiet computer before the release.

Open, and accepted unless the owner says otherwise:

- A comment `// cal-off` cannot silence the three rules, because no single file can tell whether it is still needed. The baseline and the ranges can.
- With half a million unused things one key waits up to 7 s at the end of the search, and it takes 3.8 GB. Those files are generated; no real project is known to come near.
- How often a real, whole project gets a false finding is not known: nobody has tried one.
- The corrections after the last review are tested, not reviewed again.

Afterwards the whole repository was looked through once more, not only milestone 6. Five things were corrected; the first three were reproduced before:

| Found | Now |
| --- | --- |
| a rename could write letters into an open file that its code page lacks (`Łódź` in cp850); only closed files were checked | refused, and the letters are named. The client checks it, because only it knows in which encoding a document will be saved |
| `cal-baseline.json` was written over the old one, so a full disk left half a file | the new text stands beside it as `cal-baseline.json.new` until it is complete, then takes its place |
| a file that ended its thread took up to 39 others with it, and three such files ended the whole check | a new thread reads the others. After 20 lost threads the rest is named as not read |
| the types of our messages stood in the server and again in the client, and one had drifted apart | they stand once, in `packages/server/src/protocol.ts` |
| `ProjectCheck` also ran the search for unused code after a check | a class of its own does, `UnusedAfterCheck` |

## Audit of milestone 7

On 2026-12-30: **ready**, once the pipeline has passed on Linux, Windows and Mac: it has not seen these commits.

F-RUL-7 and each row of the [acceptance table](../specs/007-rule-sets.md#acceptance) has a named test, a case or a check: H1 to H3 the cases of SEM-054 to 119, H4 and H5 `rules.test.ts` and `run.test.ts`, H6 and H7 the older tests of rule file and baseline, which did not change, H8 `product-warnings` and `corpus-problems`, H9 `corpus-editor`, H10 `speed-check` and `speed-server`, H11 `rule-page.test.ts`, H12 `complexity.test.ts`. All 23 rules in scope have a case or a reason. On the final code all tests, the corpus checks, the CRONUS checks `product-binding`, `product-types` and `product-evidence`, `test-vscode` and `check-image` found nothing wrong.

| Found | Now |
| --- | --- |
| with every rule on, a whole project took about 30 % more processor time than in milestone 6 | 7.6 % (1,480 against 1,375 s, two rounds of four checks each, old and new in turn; single checks differ by a fifth). The checks share one walk through each function, and prepare nothing that they may not need. The counts in CRONUS stayed the same |
| the program that reads declarations had grown from 86 to 327 KB, because it took the whole catalog along | 86 KB |
| after a `CASE` label that ends in `)`, a statement such as `EXIT` was coloured like a type | coloured as a statement |

A review of steps 3 to 5 came before. 14 of its findings are corrected, one was left as it is, and what the rules do not see (`RecordRef`, `+=`) is noted.

One key in an object of 3.5 MB, until its problems are shown: p95 68 to 104 ms in the new version and 70 to 110 ms in the old, in eight runs in turn with other programs of the owner running. The budget of 100 ms was missed once by each. Measured again on a quiet computer before the release.

Open, and accepted unless the owner says otherwise:

- One file of 300 MB needs 2.2 to 2.8 GB instead of 2 GB to be checked, as in milestone 6.
- The changes for speed are tested and give the same counts, but nobody has reviewed them.
- The limits of `text-too-long` are proven by the declared lengths, not by a running NAV (D16).
- A project with a rule file gets new warnings with this version. The release notes list them.

After the audit came the command *Project Settings* (F-RUL-10). It was tried by hand in VS Code in the container: creating the file, folder, numbers, a rule, a family, the light bulb, the gear and the settings page. An independent review found eleven faults, among them comments that were deleted and a pattern that could stop the server for seconds; all are corrected. Since 2026-12-31 a setting that VS Code and `cal-rules.yaml` both have is written into the file when it is changed on the settings page; every setting there has an example. `cal.completeWorkspace` was described as reporting missing objects, but changes only what hover says; the texts are corrected, and SEM-067 is still not built. A new `cal-rules.yaml` holds only what differs from the usual: with every rule and a comment on each it had over 100 lines, and nobody saw what the project had changed. So `cal-check` no longer names the rules that the file leaves out. On the same day the owner chose YAML for it ([why and how](../specs/005-project-checks.md#the-rule-file)).

On 2026-12-31 releasing, writing files, `cal-check` and the rules were looked through once more. Three of the four were reproduced:

| Found | Now |
| --- | --- |
| the last step of a release moved the `.vsix` out of `dist`, which belongs to the root of a container: the image would have been public, and the release missing | it is copied |
| a job of an older merge that is run again could release old code as the newest version | only the newest commit on `main` is released |
| `cal-check --accept` in the container made the first `cal-baseline.json` as root, so on Linux the editor could not write it | it belongs to the owner of the folder |
| the workflow that publishes named the steps of others by tags, which can be moved | by their commits; newer versions are entered by hand |

The workflow has since made the releases `2026.1231.1739` and `2026.1231.1806`.

## Next steps

1. Look at the first upload by [publish.yml](releasing.md#the-marketplace), after the next release.
2. Import edited files into C/SIDE (D16 in [milestone 4](../specs/004-checking.md)). It needs somebody with a developer licence.
3. Try the reports in GitLab and Azure DevOps, and SARIF in GitHub ([roadblock 14](roadblocks.md)).

## How the milestones were built

The comment `// cal-ignore-rule <rule-name>` (F-RUL-11), which the owner wished for on 2026-12-30, is built: `features/reported/silencing.ts` reads it together with `// cal-off`.

1. Milestone 4, step 6 of its [work order](../specs/004-checking.md#work-order): rename and quick fixes are built. Step 7 is built: call hierarchy, lenses that count uses, deleted objects. Its review found 16 faults, all corrected; deleted objects were built anew. A second review found nine more in the corrections, all corrected with tests where they are about behaviour. A third review, which also covered the recognition of test code (F-TST-2), found six small ones; five are corrected, and one is described in the spec. Step 8: D15 is met, and the lenses are measured and limited; D16 waits for somebody with C/SIDE. The milestone is audited.
2. Milestone 5: step 1 of its [work order](../specs/005-project-checks.md#work-order) is built, the index in a package of its own, and so are step 2, checking a whole project in threads, and step 3, the rule file `cal-rules.yaml`: the 14 warnings and hints count only where it exists. Step 4, the baseline `cal-baseline.json`, is built: `features/baseline/` in the core, `session/baseline-file.ts` in the server. Step 5, the command line [`cal-check`](cal-check.md) with its reports and image, is built, and so is step 6, the whole project in the editor (`session/project-check.ts`). The review of step 5 found eleven faults, the worst that files were skipped without a word; all are corrected with tests. The review of step 6 showed that the editor judged open documents and other folders, which no build server sees, so that a baseline could be written wrongly; now it reads the saved project with the code of `cal-check`. A third review of that part proved eleven faults, among them two more ways to lose entries while files change during a check; all are corrected, and these corrections are tested, not reviewed again. Step 7, the audit, is [done](#audit-of-milestone-5).
3. Then milestone 6, unused code and missing translations, and milestone 7, selected rules ([ADR 0006](decisions/0006-code-rules.md)); no more checks of that kind before. The first release comes after milestone 7.

The owner chose this order on 2026-12-30. Moved to *later*: menus, because nobody can prove how they are exported; unused keys, because SQL Server may use one that no code asks for; tests by name; the test and translation helpers.

[Milestone 6](../specs/006-unused-and-untranslated.md) is built: missing translations; globals, text constants and local functions that nothing uses, faded at once; and what nothing in the project uses, as three rules, in the background after a check, and as a list with a filter. Each step was reviewed; what the reviews found is in its [work order](../specs/006-unused-and-untranslated.md#work-order). Its audit is [done](#audit-of-milestone-6). [Milestone 7](../specs/007-rule-sets.md#work-order) is built and [audited](#audit-of-milestone-7). Next: the pipeline on its pull request, then what stands under [open](#open) before the first release. Menu items count as uses (OBJ-070), but no real menu was found to prove their form. What a text without a language means stays open (OQ-25). `[External]` keeps a function from being called unused (DCL-027), and its absence proves nothing (DCL-028).

## Local data

Microsoft's MIT-licensed `cal-open-library` is in Git, in `corpus/cal-open-library` (commit `ed9b154`, unchanged). It holds the only real text exports from Microsoft that we may publish. Other folders in `corpus/` are the owner's copies for reading; Git ignores them, and no check uses them.

Nothing below is in Git. Without it the documentation still works, but rules cannot be checked again.

| Folder | Contents | Get it again |
| --- | --- | --- |
| `.cache/nav2018-docs` | Microsoft's help topics | `catalog-fetch` |
| `.cache/nav2018-product` | C/SIDE files, CRONUS as C/AL, metadata and C#. **Never publish** | [`product-*` commands](../tools/product/README.md) |
| `samples` | public C/AL projects, for reading only ([ADR 0004](decisions/0004-provenance.md)) | `samples-fetch` |

## Reading NAV's compiled C#

The best source for "what does this C/AL mean?". Find the function in `objects/<type>-<id>.code`, then the class `<Function>_Scope` in `csharp/<type>-<id>.cs`.

| C# | Meaning |
| --- | --- |
| `GetFieldValueSafe(5, …)`, `SetFieldValueSafe(5, …)` | field number 5 of the record before it. This shows which record a bare name was bound to |
| `base.Parent.x` | a global of the object; `x` alone is a local or a parameter |
| `base.Parent.Rec` | the implicit `Rec` of a table or page, or of a report whose request page has a table (OBJ-036) |
| `DataError.ThrowError`, `TrapError` | result ignored, so failure stops the code; result used, so it does not |
| `&`, `\|` | `AND`, `OR`: both sides are evaluated |
| `InList…`, `__candidate`, with `&&` and `\|\|` | a list in `IN` or `CASE`, **not** an `AND` or `OR` |
| `new NavRecordHandle(this, 36, true, …)` | a record variable on table 36; `true` means temporary |
| `new ByRef<…>(…)` | an argument passed to a `VAR` parameter |
| `Target.Invoke(19, …)` | a call to function number 19 of another object |
| `_a45_` in a name | a space, the character with code 45 (`-`), a space: a space becomes `_`, any other sign `a` and its code |

Traps we fell into:

- `LineNo` and `"Line No."` are different names, but look alike once spaces and dots are removed. Compare exact spelling.
- Counting `&&` seemed to disprove EXP-050 until `CASE` lists were recognised. Look at the exceptions before believing a count.
- Accepted code cannot show what is *forbidden*, nor what a platform function does at run time.

## Not repeatable yet

`product-evidence` repeats 44 findings on 34 rules. These were measured once with scripts that were not kept; write a proper check before building on the exact numbers:

- how often Microsoft's code triggers each check ([chapter 10](language/10-compile-time-rules.md#how-often-microsoft-does-it)); a text search, so approximate;
- parameters named like a field of `Rec`, about 60 functions (RES-001); one of them is in `product-evidence`;
- counts of the forms of translator's notes (DCL-016).

## Practical notes

- One `.vsix` serves Windows, Linux and Mac. In tests, compare whole addresses (`toString()`), never paths: Windows has `C:` in one place and `c:` in another, and there and on a Mac `a.cal` and `A.CAL` are one file. The pipeline builds it once on Linux, then installs it in VS Code on Linux, Windows and Mac and runs the same tests there (job `vscode` in `ci.yml`); on Windows and Mac also the tests of workspace and server. `spellings.test.ts` has the addresses of each system: large drive letters, network shares, letters and marks apart (Q-COR-4). Not handled: a file opened under a name that differs from the disk in upper and lower case counts as a second file.
- When a `.txt` becomes C/AL, VS Code opens it again in its own setting for C/AL (code page 850). When that comes after we have looked at the file, it stayed in the wrong one: rarely when we had opened it again ourselves (the old, rare failure of A10 in `test-vscode`), and always when VS Code had it right at first. `encoding.ts` therefore looks again for five seconds; of 120 rounds none failed, and `test-vscode` has a case for each. Two limits: with `cal.encoding` on `auto`, letters that fit both 850 and 1252 are not asked about, whatever `files.encoding` says; and whoever chooses 850 by hand in the first five seconds gets the code page that is set.
- Windows opens a folder like a file, and gives it 0 bytes: `openFile` in `disk.ts` refuses it.
- `deleted-objects.test.ts` crashed its whole process once on Windows (exit code 2147483651) and once on Linux (`SIGABRT`, 2026-12-29). On Windows the log names the cause, `Check failed: jit_page_->allocations_.erase(addr) == 1`: a fault in Node 24 when threads that load `.ts` files are ended again and again. V8 frees WebAssembly code twice, and WebAssembly strips the types ([nodejs/node#66366](https://github.com/nodejs/node/issues/66366)). On Linux the same is probable; that log was not seen. `vitest.config.ts` switches the freeing off. The package has only JavaScript and no WebAssembly.
- Images come from a public mirror, so no Docker login is needed. It limits the downloads of each address, and the pipeline's machines share theirs: after `toomanyrequests` run the failed jobs again.
- After installing a new package, reload the window of VS Code: the old server goes on running, and starts its threads from the new files.
- The SQL Server container for CRONUS needs a normal container network. With `network_mode: none` logins hang.
- Microsoft's help site limits the rate. The fetch tool is slow on purpose.
- Several `test` containers at once disturb each other through the shared cache in `node_modules`: after a change of `vitest.config.ts` or an `install`, whole files fail with `ENOENT` in `.vitest-cache`. Run one first, then the others; run fuzz seeds one after another.
- After every change to documents or catalogs, run `docs-check` and `conformance-check`.
- Microsoft's *language* topics (operators, statements, data types) are not in `.cache/nav2018-docs`, which has only functions, properties and triggers. Read them online through the links in the chapters.
