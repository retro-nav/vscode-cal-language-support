# Roadblocks ahead

What can stop or hurt this project, the worst first. Reviewed before each milestone.

| # | Roadblock | Why it matters | What we do | Decide by |
| :-: | --- | --- | --- | --- |
| 1 | **We cannot import into C/SIDE.** It needs Windows and a licence | we can prove that a file is *unchanged* where we did not edit, but not that NAV accepts an edited one. Rename and quick fixes carry this risk | milestones 1 to 3 only read. Before milestone 4, somebody with C/SIDE imports a set of edited files | milestone 4 |
| 2 | **No full text export.** Our samples contain two reports and one XMLport, but no query or menu | their layout is known only from experience. A mistake there loses whole objects | 118,099 property values rebuilt from CRONUS's metadata are read correctly (`corpus-properties`), and all its code; so are 54 files from public projects (`corpus-samples`). The layout around them is still unproven for queries and menus, and hardly proven for reports: ask users for problem files, reduced to a new example | milestone 1 |
| 3 | **We see only code that was accepted.** CRONUS cannot show what C/SIDE rejects | semantic errors would be guesses | only syntax errors at first; others stay hints until tested ([OQ-15](language/open-questions.md)) | milestone 4 |
| 4 | **Speed on large objects.** Syntax is well within the budget, also through the server ([measured](status.md#measured)); names and references are not built yet | the largest objects have 3.5 MB; a full export 300 MB | always measure through the server (`speed-server`); measure the index in the first weeks of milestone 2 (Q-PER) | milestone 2 |
| 5 | **Rename and "unused" can never be certain.** Layouts, web services, job queues and texts use names we cannot see | a wrong answer deletes working code | preview and warnings (RES-021, RES-032); no delete command | milestone 4 |
| 6 | **.NET types are opaque.** CRONUS declares about 2,000 such variables, in 269 objects | members of these have no hover, completion or check | say so honestly (RES-013); perhaps signatures of common classes later | milestone 3 |
| 7 | **CRONUS cannot be published**, so public builds cannot test with it | a change can pass there and break on real code | `cal-open-library` and 54 public files in CI, CRONUS locally before each release (Q-COR-1), and our own cases for everything CRONUS taught us. CI passes since 2026-12-28 | milestone 1 |
| 8 | **Encodings outside Western Europe** ([OQ-01](language/open-questions.md)) | a wrong guess damages texts when saving | never re-encode; ask when unsure | milestone 1 |
| 9 | **`.txt`, `.nav` and `.cal` belong to others too** | another extension may own the file, and then nothing works | claim `.txt` and `.nav` only after reading the first line; name the other extension (F-WSP-3, F-WSP-13) | milestone 1 |
| 10 | **NAV is ending.** Microsoft's support for NAV 2018 ends in January 2028 | fewer users each year | small releases, useful from the first; help for reading old code before moving away from it matters most | always |
| 11 | **Size.** Five milestones are a lot for a small team | an unfinished parser helps nobody | each milestone is useful alone; P3 can be dropped | each milestone |
| 12 | **A closed product could still use the language server** as a separate program, without publishing its own source | the licence does not reach that far with certainty | accept it; see the limits in [ADR 0005](decisions/0005-licence.md) | — |
| 13 | **The repository is private** | the licence promises users the source, and the links in diagnostics lead there | make it public before the first release, after the rights to rules tagged `[OBS]` are settled ([status](status.md#open)) | first release |
