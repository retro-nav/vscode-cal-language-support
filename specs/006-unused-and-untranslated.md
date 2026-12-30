# 006 Unused and untranslated

Milestone 6. **Draft of 2026-12-30:** the owner has not decided the [questions](#for-the-owner-to-decide) yet. Follows [005](005-project-checks.md). Two questions that only the whole project can answer: what does nothing use any more, and which texts lack a language? Both are answered as rules, with the ranges, the baseline and the reports of milestone 5.

**Requirements:** F-USE-1 to F-USE-3, F-TRN-1.
**Rules:** `RES-020` to `024`, `RES-030` to `033`, `DCL-010` to `016`, `DCL-032`, `OBJ-034`, `OBJ-070`, `OBJ-080`, `OBJ-081`, `SEM-054`, `SEM-100`, `SEM-101`, and new ones for what is [to be settled first](#to-be-settled-first).

## Unused code

1. **Judged are** objects, fields, and functions that other objects can call. What only its own object can see is [question 1](#for-the-owner-to-decide).
2. **A use is what references find** (RES-020), by the same code (Q-COR-5): code, properties, formulas, relations, keys, layouts, subscribers. New is the menu: an object that a `MENUNODES` item names is used (OBJ-070). Lenses and references count it from then on as well.
3. **What only names itself is not used:** a function that calls itself, an object named only in its own code.
4. **Only direct uses count.** If `A` is never used and calls `B`, only `A` is reported; `B` follows in the next check, once `A` is gone. Two that use only each other are not found.
5. **Three states** (RES-030). *Unnamed*: nothing refers to it. *Named only*, for objects: it is declared as a variable or stands in `Permissions`, but is never run, called, bound or passed on. *Used*.
6. **In doubt it is used** (RES-033). A name whose meaning is not known, such as a member of a missing table, counts for everything of that name. So does every word in an object with syntax errors. Of an object that exists twice, nothing is said (OBJ-080).
7. **If a file could not be read, nothing is called unused.** The list says which file it was; `cal-check` ends with 2, as before.
8. **A reason to keep it silences the rule, not the list.** These are the reasons:

   | Reason | For |
   | --- | --- |
   | the platform runs it: subscribers, triggers, tests, handlers, upgrade code (DCL-032, RES-031) | functions, and the codeunits that hold them |
   | it publishes an event: most have no subscriber, and extensions may add one | functions |
   | a notification may run it, or its name stands in a text | functions |
   | `TRANSFERFIELDS` copies its table by field number (SEM-054) | fields |
   | its number stands in the code: as an argument of `FIELD` on a `RecordRef`; for an object, as a number of its own | fields, objects |

9. **The message says what was searched, not more:** *Nothing in this project uses function 'Harbour'.* Web services, job queues, layouts stored in the database and extensions are not seen (RES-032). The list says so at the top, and so does the help of each rule. Nothing offers to delete.
10. **Only what is ours is reported** (F-WSP-12), but uses are searched everywhere.

### Rules

| Name | Finds | At first |
| --- | --- | --- |
| `unused-object` | an object that is unnamed or named only; the message says which | hint |
| `unused-field` | a field that is unnamed | hint |
| `unused-function` | a function that is unnamed | hint |

- **They speak only in a check of the whole project:** in `cal-check`, and in the editor after *Check Project*. No key waits for them. In an open document they stay until that file changes, like everything that the project check found.
- **The place in the baseline** is the object, the field or the function itself. *Unnamed* and *named only* are one finding, so that a change between them is not new.
- **Moving a use away makes a finding elsewhere:** whoever deletes the last call of a function gets the finding at the function, perhaps in a file that they did not touch. That is wanted.

### The list (F-USE-1, F-USE-2)

A command, **C/AL: Show Unused Code**, opens a tree in the panel: state, then object, then field or function. Behind each stands its reason. What a reason keeps has a branch of its own, so that somebody can see why nothing was reported. A click opens the place.

A filter takes NAV's notation: `50000..99999|37`, `<>0`, `*post*`. It applies to number, name, type and state. The list shows our objects; a switch shows the others too. It is as old as the check that made it, and says when that was.

## Missing translations

1. **The project names its languages** in `cal-rules.json`: `"languages": ["ENU", "DEU"]`. Without that line the rule finds nothing. The action that writes the file adds the line as a comment. It is no option of the rule, because it says something about the project, like the code page.
2. **Judged are** text constants and every property that holds a list of languages, such as `CaptionML`, `ToolTipML` and `OptionCaptionML`.
3. **One finding for each text and language,** `missing-translation`, at first a warning: *The DEU text is missing.* One finding for all missing languages would come back as new whenever one of them was added.
4. **Silent are**
   - texts marked `{Locked}`, and those that have only a note (DCL-014, DCL-016);
   - texts without a letter apart from placeholders, such as `%1 - %2`: there is nothing to translate;
   - texts without any language, such as `'Nothing to post.'`, until it is settled what NAV shows there;
   - test code (OBJ-066).
5. **A language with an empty text is missing.** One that is not in the list is no mistake.
6. **A caption that does not exist at all is not reported:** most controls take it from their field. This is a limit, and the help of the rule says so.
7. **It judges one text at a time,** so it works in open documents while somebody types, like the other rules.
8. A name in `languages` that is not three capital letters, or that stands there twice, is a mistake in the file (F-RUL-2).

## How it is computed

- **One pass.** While a thread checks a file, it also notes what the file declares, which identities it uses and from where, and which names it could not understand. The main thread puts this together at the end.
- **It is made only when wanted:** if all three rules are off and nobody asked for the list, a check costs what it costs today.
- **The list and the rules use the same result,** and the reasons are those of the lenses.

## To be settled first

Each of these goes through `cal-rule` before code relies on it.

| Question | Where to look | Until then |
| --- | --- | --- |
| What does NAV show when the language of the user is missing? | Microsoft's *Multilanguage Development*; it does not change the rule, only what the help says | say nothing about it |
| What does a text constant without a language mean? | the help, and compiled code | silent |
| Does `[External]` make a function part of an interface for others? Of the functions that are not `LOCAL`, 901 of 1,668 in `cal-open-library` have it, 64 of 259 in public projects, none of 236 in NAV's exports | the help, `cal-open-library` | a reason to keep |
| How is a menu exported? We have no real file (roadblock 2) | OBJ-070 to 072, all `[OBS]` | read it as described; an item that is not understood keeps every object whose number stands in it |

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
| G11 | CRONUS (local) | no field that its compiled C# uses is called unnamed |
| G12 | `languages` missing; two languages, one of them missing in a constant, a caption and an option caption | nothing; three findings, in the editor and on the command line |
| G13 | each silent case of missing translations | silence |
| G14 | `"languages": ["enu"]`, `["ENU","ENU"]`, `[]` | marked at its place; exit code 2 |
| G15 | 300 MB in 10,000 files and in one file | at most a quarter more time than the same check without these rules, measured one after the other; the memory is published |
| G16 | 220 real files | editor and command line find the same (`corpus-editor`) |

## What is not proven

| What | What we do |
| --- | --- |
| That something is really unused. No source can prove it: code outside of the export is invisible | the message names the limit, the rules begin as hints, and nothing deletes |
| How many false findings a real project gets. Our files come from many projects, so most of their callers are missing | G10 and G11 show missed uses only; ask a user with a whole export before the release |
| The export of a menu | see above |

## Not in this milestone

Global variables, text constants and local functions, unless question 1 is answered with yes. Unused keys: SQL Server may use one that no code asks for. Chains of unused code, and what only tests use. Unused controls, columns and option members. Adding a missing language as a quick fix (F-TRN-4), tooltips that are too long, and spelling. Menu problems (F-WSP-10).

## Work order

1. **Settle** the questions above and write the rules, with their cases.
2. **Missing translations:** the smallest part, and useful alone (G12 to G14).
3. **What a file uses:** notes from the threads, menus included. Measure first (G15), then prove (G10, G11), before anything is shown.
4. **The three rules,** with reasons, baseline and reports (G1 to G8, G16).
5. **The list and its filter** (G9).
6. The audit.

Each step is reviewed before the next begins.

## For the owner to decide

| # | Question | Advice |
| :-: | --- | --- |
| 1 | Should local functions, global variables and text constants that nothing names be faded too, like unused local variables today: at once and without a rule file? | yes. Only their own object can use them, so apart from what the platform runs and what events pass on it is nearly certain, and one file is enough to know it |
| 2 | Must the workspace be declared complete before anything is called unused? | no. Few projects would ever see a finding, and the message says *in this project*. But then a function that only a missing object calls is reported, so the rules begin as hints and break no build |
| 3 | Is a tree in the panel right for the list? | yes. The *Problems* view cannot filter by number, nor show what was kept and why |
| 4 | Is a missing translation a warning? By default a warning ends `cal-check` with 1 | yes: whoever names a language wants it, and the baseline accepts the old gaps |
