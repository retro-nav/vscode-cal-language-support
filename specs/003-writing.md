# 003 Writing

Milestone 3. Built on 2026-12-28, after [002](002-meaning.md), and audited: ready. Details in the [status](../docs/status.md#audit-of-milestones-2-and-3). Helps while code is written, and shows everything that uses a name.

**Requirements:** F-CMP-1 to 7, F-SIG-1, F-SIG-2, F-NAV-2 to 4, F-NAV-10, F-NAV-11, F-HOV-6, F-INL-2, F-INL-3, F-INL-5, F-INL-6, F-LNS-2, F-WSP-5, F-WSP-12, Q-PER-2 (completion), Q-PER-3 (from the cache).
**Rules:** `RES-020`, `RES-021`, `DCL-004`, `DCL-031`, `DCL-041`, `DCL-043`, `DCL-046`, `DCL-048`, `OBJ-034`, `STM-001`.

## Behaviour

1. **References are found by identity.** Files that hold the word or the number are read, and each name in them is bound with the same function as for hover (Q-COR-5). A word that only looks the same is not a use (RES-024). There is no second index that could disagree.
2. **An incomplete answer says so.** While the workspace is being read, or after a file could not be read, the list comes with a message.
3. **References never block.** They run in short pieces, show progress, and can be stopped (Q-PER-4).
4. **Events are links.** A publisher leads to its subscribers and a subscriber to its publisher, also for the trigger events that no source mentions (DCL-043). Element arguments of subscribers are uses of that field or action.
5. **Completion offers what can stand there**, in the order of RES-001, and says where each name comes from. Where the table is not known it offers only what every record has, and no fields.
6. **Completion works in unfinished code.** The text before the cursor decides, and a missing `;`, `)` or `END` changes nothing.
7. **What is inserted compiles:** names are quoted only where they must be (LEX-002), and objects are inserted as numbers.
8. **A new variable gets a free `@` number** (DCL-004), at the end of the right `VAR` section. All other bytes stay (FMT-060).
9. **The cache is only a shortcut.** It holds declarations, never source text. A file counts as unchanged when its size and time are the same. A cache that is damaged, or of another version, is thrown away without a message.
10. **Hints for literals only** (F-INL-2). A hint that repeats what the argument says is left out.

## Acceptance

| # | Given | Then |
| --- | --- | --- |
| C1 | a field used once in each place of RES-020 | the list holds every one of them, counted by hand, and no other |
| C2 | the same list, asked from each of these places | is the same every time |
| C3 | a function called with and without `Rec.`, from another object, and as the name of a handler | all found; a function of the same name in another object is not |
| C4 | a publisher; a subscriber; a trigger event of a table | definition and implementations go both ways; a lens counts the subscribers |
| C5 | `Cust.│`, `Cust."N│`, `SETRANGE(│`, `SETRANGE("N│")` | fields where fields belong; accepting one gives exactly one pair of quotes |
| C6 | `Rec."Document Type"::│`, `DATABASE::│`, `PAGE::│` | the members in their order with ordinals; objects by name |
| C7 | `│` in a function, in a trigger, inside `WITH` | locals, parameters, fields, globals, functions, platform functions: each with its origin; no local of another function |
| C8 | `Cust : Record cust│` | offers table 18 *Customer* and inserts `Record 18` |
| C9 | an object chosen in code that no variable names yet | the variable is added with a free number, and nothing else changes |
| C10 | `Post(│`, `GET(A,│`, `STRSUBSTNO(Text001,│` | the active parameter; for the last one what the translator's note says of `%1` |
| C11 | `Post(TRUE,5)` with parameters `Preview` and `Lines` | hints *Preview:* and *Lines:*; none for `Post(Preview,Lines)` |
| C12 | each setting for hints and lenses switched off | only that one disappears |
| C13 | `Fields!Amount.Value` in a layout | leads to the column of the dataset and counts as its use |
| C14 | restart with 290 MB in 10,000 files, unchanged | ready in under 3 s; a file changed meanwhile is read again |
| C15 | completion in an object of 3.5 MB, directly after a key | 100 ms at p95 through the packaged server |
| C16 | references to a common field in 290 MB | progress is shown and the search can be stopped; a key meanwhile within 100 ms. VS Code takes only complete lists, so there are no first results |
| C17 | compiled objects of `cal-open-library`: the cursor before each member name | the name that stands there is among the proposals |

## Not in this milestone

Reference counts as lenses and call hierarchy (milestone 4), rename (milestone 4), members of .NET types (RES-013).

## Rules without a case

| Rule | Why |
| --- | --- |
| DCL-004 | it is about an edit: `completion-declarations.test.ts` (C9) |
| DCL-046 | it is about links between files: `links.test.ts` (C4) |

## Work order

1. References: *done* (`uses.test.ts`, `use-search.test.ts`, RES-020). Three threads read, search and bind (`seeker.ts`) and ask the editor's thread only for declarations. In 300 MB, 125,864 uses of `ERROR` take 16.5 s and 5,027 of `GETLASTERRORTEXT` 4.1 s, on a computer busy with other work; a key meanwhile p95 13 ms. Menu items (`RunObjectID`) are missing: no export shows how they are written.
2. Events: *done*; C4. Elements that are actions or controls of pages stay unknown, because the index has no controls.
3. Completion: *done*; C5 to C7 in `completion-names.test.ts`. C17: `corpus-completion` puts the cursor before 28,936 names of `cal-open-library` and our cases, and 61,167 names of all local C/AL; every one is proposed (a record repeated in a field argument, `Boat.SETRANGE(Boat."No.",…)`, is left out by F-CMP-4). C15: p95 23 ms in 3.5 MB directly after a key, on a busy computer.
4. Objects in declarations, adding a variable, and snippets: *done*; C8, C9 in `completion-declarations.test.ts`. Behind a type, objects are found by name or number; in code, from two letters on, objects that no variable names yet are offered with a variable of their own. Subscribers take the parameters of their publisher (DCL-041, DCL-042), handlers those of DCL-048.
5. Signatures, with placeholders: *done*; C10 in `signatures.test.ts`. An empty call, `F()`, shows its parameters as well.
6. Hints F-INL-2, 3, 5, 6: *done*; C11 in `looks.test.ts`, C12 in `links.test.ts`. All four are off by default (the owner's decision). Left out: numbers of platform options, because the catalog does not say them. Type definition and record calls: *done* (`links.test.ts`); the command *Who Writes or Reads This Table* lists calls by record, bare calls in a table's own code included. Properties (F-HOV-6, F-CMP-5) and triggers (F-CMP-7): *done* (`property-offer.ts`, `labels.ts`, `completion-properties.test.ts`, `completion-property-values.test.ts`). Which properties an element has comes from the property window (`property-matrix.json`) and the spelling of exports (`elements.json`). For names inside values the unfinished value is completed and read in a small copy of the object, so the same functions as for hover say which table counts. `corpus-completion` proves it on real files.
7. Report layouts: *done*; C13 in `uses.test.ts`, OBJ-034.
8. The cache: *done* (`cache.ts`, `index.test.ts`), C14 holds. It holds what files declare, no source text, in VS Code's storage folder of the workspace. A file is read again when its size or time differs; everything, when the extension or the code page is another one, when anything in the cache is damaged, and by the command that reads the workspace again.
9. Number ranges (F-WSP-12): *done* (`ours.ts`, `looks.test.ts`). `cal.numberRanges` is empty at first, and then every object is the user's. Names from other objects get the modifier `outside`, in italics, which every theme can show. A field with a number of ours in somebody else's table is ours. Mistakes in the syntax are shown everywhere, because in C/AL standard objects are changed too; the reports that leave others out come with milestone 4.
