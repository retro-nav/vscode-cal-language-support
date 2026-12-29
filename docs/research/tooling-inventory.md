# What C/AL tooling can do

Everything we know existing C/AL tools to offer, from daily use on large NAV projects, with our decision. "Core" means a language feature in [`product.md`](../../specs/product.md). General editor features are compared in [editor features](editor-features.md).

## Reading and navigating

| Ability | What makes it useful in C/AL | Ours |
| --- | --- | --- |
| Hover on `Rec` or a bare `INSERT` | names the table that is meant although nothing says so | F-HOV-4 |
| Hover on an option value | ordinal, caption of the same position, all members; or "not a member of" | F-HOV-5 |
| Hover on a text constant | all languages, named placeholders, and what a translation dropped | F-HOV-5, F-TRN-2 |
| Hover on a missing object | "platform table" is different from "not in this workspace" | F-HOV-7 |
| Hover on a relation | describes the target, even when it has the same name as the field it is on | F-HOV-7 |
| Definition from properties, formulas, permissions, menu items | half of NAV's references are not in code | F-NAV-1 |
| References by identity, streamed while searching | includes subscribers, relations by name, objects by number | F-NAV-4 |
| Who writes to this table? | a table does not declare `INSERT`, so there is no place to ask from. Lists each `INSERT`, `MODIFY`, `GET`, bare calls included (a quarter of all), temporary records marked | F-NAV-11 |
| Go to object | `t item` or a number; ranked by quality of match | F-WSP-6 |
| Lens above every object | used in *n* files; never used; only declared; kept because … | F-LNS-3 |
| Lens above a table | bound by 12 pages, 3 reports | F-LNS-3 |
| Lens on events | *n* subscribers, or none. Most publishers have none: that is normal | F-LNS-2 |
| Argument names in properties | reports are mostly calls inside `SourceExpr` | F-INL-2 |

## Whole-project views

| Ability | Details worth keeping | Ours |
| --- | --- | --- |
| Unused objects, fields, functions | states of RES-030, with reasons. Filter by type, name and number in NAV notation (`50000..99999`, `<>0`). The standard application is left out unless asked for; local functions cost more to compute, so they are optional | F-USE-1 to 3 |
| Menu explorer | all layers merged, three views: tree, departments by category, and problems (missing objects, changes to unknown nodes, deleted items). For a node: who points to it, and what to change when it is removed. Can show the state up to one layer | F-WSP-9, F-WSP-10 |
| Deleted but still used | marks every place that names an object just deleted in the editor, menus included | F-WSP-11 |
| Own and foreign objects | number ranges say which objects are ours; others are coloured differently and left out of reports, but always known to the index | F-WSP-12 |
| Problem report | see [lessons](engineering-lessons.md#editor-integration) | F-WSP-13 |

## Tests

| Ability | Details worth keeping | Ours |
| --- | --- | --- |
| Which tests touch this object? | test codeunits that name it. Not the same as coverage: a test may reach it through a library | F-TST-1 |
| Recognise test code | OBJ-064 | F-TST-2 |
| Start a new test for a function | offered on the declaration only; not for tests, handlers and publishers. A `LOCAL` function is tested through a public one and must not be made public for it | F-TST-3 |

Advice for whoever writes the test, person or AI: read existing tests and libraries first and never invent a helper; create data instead of assuming CRONUS records; assignment is not `VALIDATE`, and `INSERT` is not `INSERT(TRUE)`; keep setup outside `ASSERTERROR`, then check the message, or a missing setup makes the test pass; a `ReportHandler` replaces the report, so it does not test it; code that only passed a check has not been compiled, and compiled code has not been run.

## Translations

| Ability | Ours |
| --- | --- |
| languages missing in a text, against a list the project chooses | F-TRN-1 |
| placeholders that differ between languages, also `#1###` and `@1@@@` | F-TRN-2 |
| option captions that do not line up with the options, per language | F-TRN-3 |
| tooltips: missing, unfinished, or too long | style; left to others |

## For other programs and AI agents

The index answers questions that text search cannot: an object's structure, references filtered by kind of caller, relations in and out of a table, events published and subscribed, the structural difference between two versions of an object, tests that name it, unused items, and problems in text that is not saved yet. **F-EXT-1**, later: first as functions of the core, then as an interface.

Lessons: every answer says whether the index was ready. Nothing starts a second index. Access from outside the editor is local, protected by a token, and off until the user turns it on.

## Checks

Facts behind useful checks are rules SEM-050 to SEM-083. The rest is style or team policy, which the language support leaves out on purpose: one that mixes taste with errors is not trusted. They are candidates for the optional rules of milestones 6 and 7 ([ADR 0006](../decisions/0006-code-rules.md)). Many match [CodeCop](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/developer/analyzers/codecop), Microsoft's rules for AL.

| Group | Checks |
| --- | --- |
| Layout | spaces around operators, after `NOT`, none after a sign; blank lines; `BEGIN` on the line of `THEN`; `END ELSE` together; keywords at the start of a line; `THEN` under its `IF`; operators at line ends; `REPEAT` on its own line; `CASE` branch on the next line; no block comments |
| Structure | `BEGIN` only around several statements; `IF` directly in `IF`; long `ELSE IF` chains; needless `ELSE` after `EXIT`; empty statements; empty parentheses; comparison with `TRUE`; constant on the left; cyclomatic and nested complexity; several `IF`s guarding one call |
| Team policy | company prefix on object and field names; markers around changed code with a task number |
| Declarations | naming of parameters, globals and temporary records; order; reserved names; names hiding a field or function; `VAR` parameters never written; unused variables, parameters, local functions; subscribers not `LOCAL` |
| Design | no `WITH`; triggers only call functions; objects by name, not number; codeunits through variables; pages through *Page Management*; needless `Rec.`; unexplained numbers; production code using test code |
| Data | own fields in the own number range; `DropDown` and `Brick` groups; `DataPerCompany` stated; repeated `DataClassification`; editable FlowFields |
| Texts | messages as constants; punctuation; tooltip wording; e-mail addresses in code |
| Results | ignored `GET` results; paths without a return value; unreachable code; `DELETEALL` without `ISEMPTY` |
| Rejected | *triggers do not run on temporary records*: they do (OBJ-016), and removing `TRUE` breaks code. *`GET` needs every key field*: it does not (SEM-053). *Assigning a FlowFilter has no effect*: it stores the value (SEM-050) |

Around checks, tools also offer: one configuration for editor and build server; accepted old findings, recognised by the content of the line rather than its number; checking only changed files while knowing the whole project; reports for review systems. F-RUL-1 to 7 take these up.
