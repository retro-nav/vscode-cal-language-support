# 006 Unused and untranslated

Milestone 6. The owner decided the [questions](#decided-by-the-owner) on 2026-12-30. Follows [005](005-project-checks.md). Two questions that only the whole project can answer: what does nothing use any more, and which texts lack a language? Both are answered as rules, with the ranges, the baseline and the reports of milestone 5.

**Requirements:** F-USE-1 to F-USE-3, F-TRN-1.
**Rules:** `RES-020` to `024`, `RES-030` to `033`, `DCL-010` to `017`, `DCL-027`, `DCL-028`, `DCL-032`, `OBJ-034`, `OBJ-070`, `OBJ-080`, `OBJ-081`, `SEM-054`, `SEM-093`, `SEM-094`, `SEM-100`, `SEM-101`, and new ones for what is [to be settled first](#to-be-settled-first).

## Unused code

1. **Judged by the rules are** objects, fields, and functions that other objects can call. **What only its own object can see** belongs to the language support, like unused local variables: local functions, global variables and text constants that nothing names are faded at once, without a rule file. Kept are what the platform runs (DCL-032), globals that an event passes on (DCL-042), and everything in an object with a syntax error.
2. **A use is what references find** (RES-020), by the same code (Q-COR-5): code, properties, formulas, relations, keys, layouts, subscribers. New is the menu: an object that a `MENUNODES` item names is used (OBJ-070). Lenses and references count it from then on as well.
3. **What only names itself is not used:** a function that calls itself, an object named only in its own code.
4. **Only direct uses count.** If `A` is never used and calls `B`, only `A` is reported; `B` follows in the next check, once `A` is gone. Two that use only each other are not found.
5. **Three states** (RES-030). *Unnamed*: nothing refers to it. *Named only*, for objects: it is declared as a variable or stands in `Permissions`, but is never run, called, bound or passed on. *Used*.
6. **In doubt it is used** (RES-033). A name whose meaning is not known, counts for everything of that name; only what stands behind a record of a missing table is certainly not ours. If a page exists twice, a link to it counts for the table of the first one only: a known limit. So does every word in an object with syntax errors, in a `Form` or `Dataport`, which NAV 2018 does not have, in a section of older versions, and in text outside of every object, as a merge conflict leaves it. Of an object that exists twice, nothing is said (OBJ-080), nor of two objects of one type with the same name.
7. **If a file could not be read, nothing is called unused.** The list says which file it was; `cal-check` ends with 2, as before.
8. **A reason to keep it silences the rule, not the list.** These are the reasons:

   | Reason | For |
   | --- | --- |
   | the platform runs it: subscribers, triggers, tests, handlers, upgrade code (DCL-032, RES-031) | functions, and the codeunits that hold them |
   | it is `[External]`: extensions may call it (DCL-027) | functions |
   | it publishes an event: most have no subscriber, and extensions may add one | functions |
   | a notification may run it, or its name stands in a text | functions |
   | `TRANSFERFIELDS` copies its table by field number (SEM-054) | fields |
   | its number stands in the code: as an argument of `FIELD` on a `RecordRef`; for an object, as a number of its own | fields, objects |

   An object that holds such a function is kept for the same reason. A view in a text, such as `'WHERE(No.=CONST(1))'`, counts as a use of every word in it.
9. **The message says what was searched, not more:** *Nothing in this project uses function 'Harbour'.* Web services, job queues, layouts stored in the database and extensions are not seen (RES-032). The list says so at the top, and so does the help of each rule. Nothing offers to delete.
10. **Only what is ours is reported** (F-WSP-12), but uses are searched everywhere.

### Rules

| Name | Finds | At first |
| --- | --- | --- |
| `unused-object` | an object that is unnamed or named only; the message says which | hint |
| `unused-field` | a field that is unnamed | hint |
| `unused-function` | a function that is unnamed | hint |

- **They speak only in a check of the whole project:** in `cal-check`, and in the editor after *Check Project*. No key waits for them. In an open document they stay until that file is saved, and move with the text.
- **In the editor what they find is faded** at its name, like an unused variable, also when the project makes a rule a warning.
- **The place in the baseline** is the object, the field or the function itself. *Unnamed* and *named only* are one finding, so that a change between them is not new.
- **A comment in the function cannot silence them,** because they are about the whole project, and `useless-silencing` could not judge such a comment in one file. The baseline accepts them.
- **Accepting before the search is over** accepts what the build server would find, and the message says how much of it nobody has seen yet.
- **Moving a use away makes a finding elsewhere:** whoever deletes the last call of a function gets the finding at the function, perhaps in a file that they did not touch. That is wanted.

### The list (F-USE-1, F-USE-2)

A command, **C/AL: Show Unused Code**, opens a tree in the panel: state, then object, then field or function. What was kept has its reason behind it. What a reason keeps has a branch of its own, so that somebody can see why nothing was reported. A click opens the place.

A filter takes NAV's notation: `50000..99999|37`, `<>0`, `*post*`. It applies to number, name, type and state, with `|` and `<>` for each; a blank joins several, and a name with blanks stands in quotes. What is not understood, such as `&`, is refused with a message. The number is that of the object, and a name fits the thing or its object. The list shows our objects; a switch shows the others too. It is as old as the check that made it, and says when that was.

## Missing translations

1. **The project names its languages** in `cal-rules.json`: `"languages": ["ENU", "DEU"]`. Without that line the rule finds nothing. The action that writes the file adds the line as a comment. It is no option of the rule, because it says something about the project, like the code page.
2. **Judged are** text constants and every property that holds a list of languages, such as `CaptionML`, `ToolTipML` and `OptionCaptionML`.
3. **One finding for each text and language,** `missing-translation`, at first a warning: *The DEU text is missing, so users read another language.* It is no error, because it compiles (DCL-017). One finding for all missing languages would come back as new whenever one of them was added.
4. **The language is marked** that stands there already, `ENU` before others. **Silent are**
   - texts marked `{Locked}`, and those that have only a note (DCL-014, DCL-016);
   - texts without a letter apart from placeholders, such as `%1 - %2`: there is nothing to translate;
   - texts without any language, such as `'Nothing to post.'`, because nobody has proven what NAV shows there (OQ-25);
   - test code (OBJ-066).
5. **A language with an empty text is missing.** One that is not in the list is no mistake.
6. **A caption that does not exist at all is not reported:** most controls take it from their field. This is a limit, and the help of the rule says so.
7. **It judges one text at a time,** so it works in open documents while somebody types, like the other rules.
8. A name in `languages` that is not three capital letters, or that stands there twice, is a mistake in the file (F-RUL-2).

## How it is computed

- **In the editor it comes later.** *Check Project* shows its problems as soon as it has them. What nothing uses is then searched in the background, in a pass of its own that shows no progress, and appears when it is ready. A second message comes only when somebody can do something: unused code is new, accepted unused code is used again, or the search could not be finished.
- **Whoever asks sees progress.** *Show Unused Code* is such a question, like *Find All References*, rename and *Check Project*: it shows how many files are done, and it can be stopped. If the background is searching already, the command joins that search instead of beginning another one.
- **If files change or arrive while it runs,** it begins again, up to three searches in all: a use may have gone or come. A file that is saved meanwhile shows its own finding after the next check.
- **In `cal-check` it is one pass,** because a build needs the whole answer. While a thread checks a file, it also notes what the file declares, which identities it uses and from where, and which names it could not understand. The main thread puts this together at the end.
- **It is made only when wanted:** if all three rules are off and nobody asked for the list, a check costs what it costs today.
- **The list and the rules use the same result,** and the reasons are those of the lenses.

## To be settled first

Each of these goes through `cal-rule` before code relies on it.

| Question | Where to look | Until then |
| --- | --- | --- |
| What does a text constant without a language mean? | the help, and compiled code | **not to be settled without C/SIDE** (OQ-25), and found in no real file: silent |
| Does `[External]` make a function part of an interface for others? Of the functions that are not `LOCAL`, 901 of 1,668 in `cal-open-library` have it, 64 of 259 in public projects, none of 236 in NAV's exports | the help, `cal-open-library` | **Settled as far as it can be** (DCL-027, OQ-26): a reason to keep. Without it a function can still be called from outside (DCL-028), so the message claims nothing about that |
| How is a menu exported? We have no real file (roadblock 2) | OBJ-070 to 072, all `[OBS]` | **Settled as far as it can be:** read as described, so that hover, references and lenses know these uses (case of OBJ-070). No real file was found. An item that is not understood keeps every object whose number stands in it |

## Acceptance

The letter F is left out: requirements begin with it.

| # | Given | Then |
| --- | --- | --- |
| G1 | an object, a field and a function that nothing names; the same with one use in each place of RES-020 and in a menu | one finding each; silence |
| G2 | an object that is only a variable; one in `Permissions` only; one passed to a function; one run by `PAGE.RUN(50000)` | *named only*, *named only*, used, used |
| G3 | a function that only calls itself; an object that names only itself | reported |
| G4 | each reason of behaviour 8 | no finding, but in the list, with the reason |
| G5 | a use through a missing table; one in an object with a syntax error; an object that exists twice | silence |
| G6 | a file that cannot be read | nothing is called unused; the list and `cal-check` name the file, exit code 2 |
| G7 | a baseline, then the last call of a function deleted in another file | one new finding, at the function |
| G8 | no number ranges; ours only | everything is judged; findings only in ours, and uses in Microsoft's objects count |
| G9 | the list with `50000..59999`, `<>0`, `*post*`, a type and a state | exactly those |
| G10 | 220 real files | every word that is called unnamed is searched as text; each place where it stands all the same is explained |
| G11 | CRONUS (local) | no field that its compiled C# uses is called unnamed: shown by `product-binding`, which compares every field that a name is bound to with the one that NAV's compiler used. Uses are collected from the same bindings |
| G12 | `languages` missing; two languages, one of them missing in a constant, a caption and an option caption | nothing; three findings, in the editor and on the command line |
| G13 | each silent case of missing translations | silence |
| G14 | `"languages": ["enu"]`, `["ENU","ENU"]`, `[]` | marked at its place; exit code 2 |
| G8a | a local function, a global variable and a text constant that nothing names, without a rule file; the same with each reason to keep them | faded; silence |
| G15 | 300 MB in 10,000 files and in one file | in the editor the problems come no later than without these rules; in `cal-check` at most a quarter more time, measured one after the other; the memory is published |
| G16 | 220 real files | editor and command line find the same (`corpus-editor`) |

## What is not proven

| What | What we do |
| --- | --- |
| That something is really unused. No source can prove it: code outside of the export is invisible | the message names the limit, the rules begin as hints, and nothing deletes |
| Unused code in originals that exist in several versions (`--accept --from`): each object is there twice, so nothing is said about it (OBJ-080), and nothing accepted | name one version of the originals, or set `numberRanges` |
| How many false findings a real project gets. Our files come from many projects, so most of their callers are missing | G10 and G11 show missed uses only; ask a user with a whole export before the release |
| The export of a menu | see above |
| The mark in an open document whose text is not saved: with two functions of one name, or the object pasted a second time, it may stand at the other one; when quotes were added to the name, it is too short | saving and checking again puts it right |

## Not in this milestone

Unused keys: SQL Server may use one that no code asks for. Chains of unused code, and what only tests use. Unused controls, columns and option members. Adding a missing language as a quick fix (F-TRN-4), tooltips that are too long, and spelling. Menu problems (F-WSP-10).

## Rules without a case

| Rule | Why |
| --- | --- |
| RES-030 | needs several files: `unused-in-project.test.ts` |
| RES-031 | the same |
| DCL-027 | the same: a reason to keep a function |
| DCL-028 | says why the message claims so little |
| RES-032 | says what the message and the list have to tell |
| RES-033 | says what to do in doubt; G5 shows it |
| SEM-054 | only a reason to keep a field: step 5 |
| SEM-101 | is measured on real code (G10, G11) |

## Work order

1. **Settle** the questions above: *done*. What only C/SIDE or an extension can prove is open (OQ-25, OQ-26).
2. **Missing translations:** *built* (G12 to G14; `missing-translations.ts`). With `ENU`, `DEU` and `RUS` as languages, 220 real files have 3,190 gaps; those looked at are all real. The review found that adding one language made the accepted gaps of the others new again, and that the heading of a report's filter was never read as a list of languages (`ReqFilterHeadingML`); both are fixed.
3. **What a file uses:** notes from the threads, menus included. Measure first (G15), then prove (G10, G11), before anything is shown. *Built*, and shown nowhere yet: `features/unused/` in the core, `uses` in `checkFiles`. `corpus-unused` searches as text what is called unused (G10): of 189 things in 220 real files, the names of 23 stand somewhere else, in a comment, a caption, or as a function of the same name in another object. The first run found one gap: nobody reads what the names in forms of NAV 2009 mean, so every word in a `Form` or `Dataport` now counts as a use. An independent review then proved 13 more faults, most of them uses that were missed; all are fixed with tests but the known limit in behaviour 6. G11: of 161,235 fields in the code of CRONUS none is bound wrongly. G15: with uses, 10,000 files took 61 s instead of 47 (181 s of processor time instead of 165), and at most 1.7 GB instead of 1.4; one file 51 s instead of 64 (183 s of processor time instead of 181), and 2.8 GB instead of 2.4. Other programs were running, so the processor time is the better measure: 1 to 10 % more.
4. **What only its own object can see:** *built* before step 3 (G8a, SEM-093, SEM-094; `unused-members.ts`), because one file is enough. In 220 real files it fades 34 globals and 5 local functions, all of them in public files and exports of NAV, none in `cal-open-library`. A text search found 37 of these names nowhere else in their object; the other two stand only in a comment and as a local variable. The other way round, it found none that was missed, except in objects of NAV 2009 (`Form`), whose meaning nobody reads.
5. **The three rules,** with reasons, baseline and reports (G1 to G8, G16): *built* (`unused-finding.ts` in the core, `unused-search.ts` in the server; `unused-finding.test.ts`, and `unused.test.ts` in `check` and `server`).
6. **The list and its filter** (G9): *built* (`unused-view.ts`, `unused-tree.ts` and `unused-filter.ts` in the client; `unused-filter.test.ts`). A review of steps 5 and 6 found twelve faults. The worst called something unused that is used: when a file arrived during the search, when an accepted finding came back in an open document, and when a view stood in a text constant. Ten are corrected with tests; two are described as limits: the one about files saved meanwhile, and originals in several versions.
7. The audit: [done](../docs/status.md#audit-of-milestone-6). A third review, of the last corrections, found seven more faults: five are corrected with tests, two small ones are described under [What is not proven](#what-is-not-proven).

Each step is reviewed before the next begins.

## Decided by the owner

On 2026-12-30:

| Question | Decision |
| --- | --- |
| Are local functions, global variables and text constants that nothing names faded at once, without a rule file? | yes |
| Must the workspace be declared complete before anything is called unused? | no. The message says *in this project*, and the rules begin as hints |
| Is a missing translation an error or a warning? | an error only if C/SIDE refuses it. It does not (DCL-017), so a warning |
| Is a tree in the panel right for the list? | yes, tried with a prototype: state, object, then field or function; one box for the filter |
| Must the editor say at once what nothing uses? | no: what nobody asked for, such as counting uses, runs in the background. What the user starts, such as *Find All References*, shows progress |
| How does unused code look in the editor? | faded, all of it alike: variables, parameters, functions, fields and objects |
