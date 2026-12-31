# Product requirements

**C/AL Language for Dynamics NAV** makes working with exported NAV 2018 objects as comfortable as working in a modern language.

**For** NAV developers who keep C/AL in text files and Git, those maintaining or migrating old solutions, and people (or AI agents) reading C/AL without a C/SIDE client.

**Free and open source** ([AGPL 3.0](../docs/decisions/0005-licence.md)). There is no paid version; users who like it can sponsor the project.

**Scope:** language intelligence, and what follows directly from it: unused code, translations, tests. On top of it, and only where a project asks for them: code rules with a baseline and reports for build servers ([ADR 0006](../docs/decisions/0006-code-rules.md)). **Out of scope:** importing or compiling in NAV, AL, conversion to AL. Others can build on the core too (F-CHK-1, F-EXT-1). What other tools do is listed in the [inventory](../docs/research/tooling-inventory.md).

Priorities: **P1** the plugin is not useful without it, **P2** expected from a mature plugin, **P3** later. Milestones are at the end.

## Marketplace listing

| Field | Value |
| --- | --- |
| Display name | C/AL Language for Dynamics NAV |
| Extension name | `cal-language` |
| Description | C/AL (CAL) for Microsoft Dynamics NAV 2018, Navision and C/SIDE: go to definition, find references, completion, hover and error checking for exported objects. |
| Categories | Programming Languages, Linters, Snippets |
| Pricing | `Free`, with a `sponsor` link |
| Licence | `AGPL-3.0-or-later` |
| Keywords | `c/al` `cal` `c-al` `nav` `nav18` `nav2018` `nav 2018` `nav2017` `nav2016` `navision` `dynamics nav` `dynamics-nav` `microsoft dynamics nav` `c/side` `cside` `finsql` `cronus` `erp` `bc14` `business central` `txt` `fob` |

The Marketplace allows 30 keywords. Rank for broad words like `nav` depends on installs and cannot be promised.

## Highlighting

| ID | Requirement | P | M |
| --- | --- | :-: | :-: |
| **F-HL-1** | TextMate grammar colours a file at once, before the server starts. Braces are structure or comment by section; RDL is highlighted as XML | P1 | 1 |
| **F-HL-2** | Semantic colours separate field, local, global, parameter, function, platform function, option member, object and type; modifiers: declaration, write, temporary, deprecated. Standard token types only, so every theme works | P1 | 2 |

## Hover

| ID | Requirement | P | M |
| --- | --- | :-: | :-: |
| **F-HOV-1** | Variables, parameters, fields, functions, objects: declaration, type, and where it is declared | P1 | 2 |
| **F-HOV-2** | Fields: number, type, `FieldClass`, caption, option members with ordinals, relation and formula in readable form | P1 | 2 |
| **F-HOV-3** | Platform functions: signature, own-words description, what ignoring the result does (EXP-023), link to Microsoft's topic | P1 | 2 |
| **F-HOV-4** | Bare names say what they bound to and why: `Name — field of Customer, through WITH` | P1 | 2 |
| **F-HOV-5** | Text constants in all languages, with the translator's note; the option value behind an ordinal; the object behind an id | P1 | 2 |
| **F-HOV-6** | Properties and attributes: meaning and allowed values | P2 | 3 |
| **F-HOV-7** | Says why something is not found: platform table, not in this workspace, or not a member. A name in a relation describes its target | P1 | 2 |

## Navigation

| ID | Requirement | P | M |
| --- | --- | :-: | :-: |
| **F-NAV-1** | Go to definition from every name and every object id, in code **and** in properties and formulas | P1 | 2 |
| **F-NAV-2** | Go to type definition: from a variable to its table, page, codeunit | P2 | 3 |
| **F-NAV-3** | Go to implementations: from a publisher to its subscribers. Go to definition: from subscriber to publisher | P1 | 3 |
| **F-NAV-4** | Find all references by identity, not spelling, over every place in RES-020 | P1 | 3 |
| **F-NAV-5** | Highlight occurrences with read/write; matching `BEGIN`/`END`, `IF`/`ELSE`, `CASE`/`END`, loop and `BREAK`, function and its `EXIT`s | P2 | 2 |
| **F-NAV-6** | Outline and breadcrumbs: sections, fields, keys, controls as a tree, functions, triggers | P1 | 1 |
| **F-NAV-7** | Workspace symbols: objects, fields, functions; also by number: `t18`, `cod80` | P1 | 2 |
| **F-NAV-8** | Call hierarchy, in and out, following event subscriptions | P2 | 4 |
| **F-NAV-10** | Between a report's layout and its dataset: `Fields!` and `Parameters!` lead to the column or label, and count as uses (OBJ-034) | P2 | 3 |
| **F-NAV-11** | Who inserts, modifies, deletes or reads this table: all record calls, also bare ones, with temporary records marked | P2 | 3 |
| **F-NAV-9** | Links from platform functions, properties and triggers to their topic | P3 | 4 |

## Completion and signatures

| ID | Requirement | P | M |
| --- | --- | :-: | :-: |
| **F-CMP-1** | After `.`: fields and functions of the record or object, controls of `CurrPage`, columns of a query; quoted where needed | P1 | 3 |
| **F-CMP-2** | After `::`: option members with ordinals, object names, platform options | P1 | 3 |
| **F-CMP-3** | Bare names, in scope order (RES-001), each saying where it comes from | P1 | 3 |
| **F-CMP-4** | In field arguments only fields of the receiver (EXP-030) | P1 | 3 |
| **F-CMP-5** | Property names allowed on this element, and their values, including `Image` names; names inside formulas, views and links from the correct table | P2 | 3 |
| **F-CMP-6** | Object ids in declarations by typing the *name*: `Record cust` → `Record 18`. Completing an undeclared object can add its variable | P1 | 3 |
| **F-CMP-7** | Snippets for statements, triggers, handlers and event subscribers with the publisher's exact signature | P2 | 3 |
| **F-CMP-8** | Postfix templates on records: `.find`, `.loop`, `.get` | P3 | 4 |
| **F-SIG-1** | Signature help for user and platform functions; active parameter, `VAR` marked, optional parameters | P1 | 3 |
| **F-SIG-2** | `STRSUBSTNO`, `ERROR`, `MESSAGE`, `CONFIRM`: one parameter per placeholder in the text, named by the translator's note (DCL-012) | P2 | 3 |

## Inlay hints and code lens

Hints F-INL-1 to F-INL-8 are defined with examples in [editor features](../docs/research/editor-features.md#inlay-hints-in-full). Each has its own setting.

| ID | Requirement | P | M |
| --- | --- | :-: | :-: |
| **F-INL-1** | object name behind an id | P1 | 2 |
| **F-INL-2** | parameter names; when switched on, for literals or for every argument | P1 | 3 |
| **F-INL-3** | option ordinals | P2 | 3 |
| **F-INL-4** | text constant content | P1 | 2 |
| **F-INL-5** | what a `WITH` name binds to (off) | P2 | 3 |
| **F-INL-6** | temporary record (off) | P2 | 3 |
| **F-INL-7** | end-of-block labels | P3 | 4 |
| **F-INL-8** | interpreted dates | P3 | 4 |
| **F-LNS-1** | Lens: reference count on functions, tables and fields; counted only when visible, never blocking | P2 | 4 |
| **F-LNS-2** | Lens: number of subscribers on a publisher; publisher on a subscriber | P1 | 3 |
| **F-LNS-3** | Lens above every object: used in *n* files, bound by *n* pages, or its state from RES-030 with the reason. The number equals the list behind it. Above 50 MB of C/AL a link to the list instead of the number | P2 | 4 |

## Diagnostics

| ID | Requirement | P | M |
| --- | --- | :-: | :-: |
| **F-DIA-1** | Syntax errors with precise range and a message saying what to do; one mistake gives one error | P1 | 1 |
| **F-DIA-2** | Semantic errors `SEM-003` to `SEM-016`, subject to certainty (SEM-100) | P1 | 4 |
| **F-DIA-3** | Unused locals and parameters, unreachable code: faded hints, never errors; DCL-032 respected | P2 | 4 |
| **F-DIA-4** | Uses of obsolete tables, fields and keys are struck through | P3 | 4 |
| **F-DIA-5** | Foreseeable run-time errors, as warnings | P3 | 4 |
| **F-DIA-6** | Every diagnostic has a stable code linking to its rule, and can be switched off | P1 | 1 |
| **F-DIA-7** | A finding can be silenced in the code with a comment and a reason, placed where it survives import (FMT-061) | P2 | 4 |
| **F-CHK-1** | Other extensions can add their own checks on our syntax tree and index | P3 | later |

## Editing and refactoring

| ID | Requirement | P | M |
| --- | --- | :-: | :-: |
| **F-EDT-1** | Folding: objects, sections, entries, functions, blocks, comments, `//#region` | P1 | 1 |
| **F-EDT-2** | Smart selection along the syntax tree | P2 | 1 |
| **F-EDT-3** | Auto-indent, comment toggling, bracket and `BEGIN`/`END` pairs; word selection includes quoted names | P1 | 1 |
| **F-EDT-4** | Format code bodies in C/SIDE style; the layout around them is never touched | P3 | 4 |
| **F-REF-1** | Rename locals, parameters, globals, functions and fields across the workspace, quoting as needed, with preview; warn about dynamic use (RES-021) | P2 | 4 |
| **F-REF-2** | All edits satisfy FMT-060 and use valid `@` numbers (DCL-004) | P1 | 1 |
| **F-REF-3** | Quick fixes: remove `;` before `ELSE`, add parentheses for precedence, declare a missing variable, correct a misspelt name, update a subscriber's signature | P2 | 4 |
| **F-REF-4** | Extract function or variable | P3 | later |

## Workspace

| ID | Requirement | P | M |
| --- | --- | :-: | :-: |
| **F-WSP-1** | Works without configuration on a folder of exports, one object per file or many | P1 | 1 |
| **F-WSP-2** | Encoding per workspace, detected or set. Mojibake is recognised and explained, with a one-click fix (FMT-003) | P1 | 1 |
| **F-WSP-3** | Claims `.cal`; claims `.txt` and `.nav` only when they contain C/AL; in upper and lower case (FMT-002) | P1 | 1 |
| **F-WSP-4** | Index in the background with progress; single-file features work meanwhile | P1 | 2 |
| **F-WSP-5** | Index survives restarts; branch switches and external edits are picked up | P2 | 3 |
| **F-WSP-6** | *Go to object* by type and number or name | P1 | 2 |
| **F-WSP-9** | The merged department menu as a tree, from all MenuSuite layers (OBJ-071) | P3 | later |
| **F-WSP-10** | Menu problems: missing objects, changes to unknown nodes; for a node, who points to it and what to repair when it is removed (OBJ-072) | P3 | later |
| **F-WSP-11** | After an object is deleted in the editor, everything that still names it is marked, until repaired or restored. Never after a branch switch | P2 | 4 |
| **F-WSP-12** | Number ranges say which objects are ours. Others stay known to every feature, but are left out of reports and coloured differently | P2 | 3 |
| **F-WSP-13** | *Report a problem*: one command collects the state needed to help, without source code. Says so when another extension owns `.cal` | P1 | 1 |
| **F-WSP-7** | Object explorer view | P3 | 4 |
| **F-WSP-8** | Missing objects are treated as unknown, unless the workspace is declared complete (OBJ-081) | P1 | 2 |

## Unused code

| ID | Requirement | P | M |
| --- | --- | :-: | :-: |
| **F-USE-1** | List of unused objects, fields and functions, by the states of RES-030, each with its reason, and what was kept and why | P2 | 6 |
| **F-USE-2** | Filter by type, name, state and number, in NAV notation: `50000..99999`, `<>0` | P2 | 6 |
| **F-USE-3** | Shows its limits (RES-032) and never offers to delete | P2 | 6 |

## Translations

| ID | Requirement | P | M |
| --- | --- | :-: | :-: |
| **F-TRN-1** | Texts and captions missing a language, from a list set by the project; off until set | P2 | 6 |
| **F-TRN-2** | Placeholders that differ between languages (DCL-015), shown at the text and in hover | P1 | 4 |
| **F-TRN-3** | Option captions that do not line up with the options, per language (PRP-053) | P1 | 4 |
| **F-TRN-4** | Quick fix: add the missing language with the `ENU` text as a start; the user translates | P3 | later |

## Tests

| ID | Requirement | P | M |
| --- | --- | :-: | :-: |
| **F-TST-1** | Tests that name this object or function, directly or through a library, marked as *names*, not as coverage | P2 | later |
| **F-TST-2** | Test code is recognised (OBJ-064), so checks can judge it differently (OBJ-066) | P2 | 4 |
| **F-TST-3** | New test function from a declaration: correct attributes, handlers and signature; body left to the user | P3 | later |

## Code rules

An optional layer ([ADR 0006](../docs/decisions/0006-code-rules.md)): nothing above depends on it.

| ID | Requirement | P | M |
| --- | --- | :-: | :-: |
| **F-RUL-1** | Without the project's rule file no rule runs, and everything else works in full | P1 | 5 |
| **F-RUL-2** | One file for editor and build server: rules on and off, severity, options, object types and number ranges. Where it exists, every rule is on unless it says otherwise | P1 | 5 |
| **F-RUL-3** | The first use of the project settings (F-RUL-10) writes that file, after asking, with what is set now and differs from the usual | P2 | 5 |
| **F-RUL-4** | A baseline accepts what is found today, survives moved lines and files, loses what was repaired with an update, and grows only on a separate request | P1 | 5 |
| **F-RUL-5** | A program on the command line checks the project and says by its exit code: clean, new findings, or not able to check | P1 | 5 |
| **F-RUL-6** | Reports that GitHub, GitLab and Azure DevOps show themselves | P1 | 5 |
| **F-RUL-7** | Rule sets after CodeCop, Microsoft's C/AL guidelines and others, each rule with its source and its count in CRONUS | P1 | 7 |
| **F-RUL-8** | A command checks the whole project in the editor, shows what is new among the problems, and offers to update the baseline or to accept what is new | P2 | 5 |
| **F-RUL-9** | The rule file can name a version, `rulesUpTo`: rules that are newer are listed, but do not count. For a project where the editor is newer than the build server | P3 | later |
| **F-RUL-10** | A command shows the project's settings and rules in a searchable list with their values, and changes them from choices, with mistakes told while typing. It writes `cal-rules.yaml`, keeps its comments, and saves it. Linked from the open file and from the light bulb of a finding. A setting of VS Code that the file has too is written into the file when it is changed, and a second command, linked on the settings page, writes all of them | P2 | 7 |
| **F-RUL-11** | A comment `// cal-ignore-rule <rule-name>` in the code switches this rule off for the next line with code, in the editor and in `cal-check`. Several rules with commas; a reason behind a colon is welcome. A name that is no such rule is marked, and so is a comment that hides nothing any more | P2 | 7 |

## Interfaces

| ID | Requirement | P | M |
| --- | --- | :-: | :-: |
| **F-EXT-1** | The index can be queried by other extensions and by AI agents, locally and only when switched on. Every answer says whether the index was complete | P3 | later |

## Quality requirements

| ID | Requirement |
| --- | --- |
| **Q-COR-1** | **No false errors** on compiled objects: `cal-open-library` in CI; the CRONUS database and a full NAV export locally before each release |
| **Q-COR-6** | Nothing is skipped silently: what the parser does not understand becomes a visible node, and there are none in CRONUS. "Unused" is not reported for files that contain one |
| **Q-COR-2** | Every file parses to a tree that prints back byte for byte, valid or not |
| **Q-COR-3** | No input crashes or hangs the server: fuzz tests cut, duplicate and shuffle valid objects |
| **Q-COR-4** | Same behaviour for every path: Windows drive letters, network shares, spaces, percent-encoding, `.TXT` and `.txt`. Tested in CI with such paths |
| **Q-COR-5** | One answer per question: hover, definition, references, lens and reports use the same functions |
| **Q-PER-1** | Keystroke to updated colours and diagnostics: 100 ms at p95 on a 3.5 MB object |
| **Q-PER-2** | Completion 100 ms, hover and definition 50 ms, at p95 with a warm index |
| **Q-PER-3** | First index of 300 MB under 15 s, from cache under 3 s, memory under 1.5 GB |
| **Q-PER-4** | Any request can be cancelled; indexing never delays a keystroke |
| **Q-PER-5** | Colours, folding, outline and hints never wait for the index; navigation waits at most 1.5 s and says when the answer is incomplete |
| **Q-OPS-1** | One universal `.vsix`, no other prerequisite, works offline |
| **Q-OPS-2** | No telemetry. Source code never leaves the machine |
| **Q-OPS-3** | All development in Docker ([ADR 0003](../docs/decisions/0003-docker-only-toolchain.md)) |
| **Q-OPS-4** | `core` has no dependency on VS Code, LSP or Node. Its only package is `yaml`, which has none itself |
| **Q-USE-1** | Every hint, lens and warning can be switched off separately. Defaults are quiet |

The numbers in Q-PER are targets. What has been measured is in the [status](../docs/status.md#measured).

## Milestones

| M | Name | The user gets | Main work |
| :-: | --- | --- | --- |
| 1 | **Syntax** | colours, outline, folding, selection, reliable syntax errors, correct encoding | lexer, lossless parser, property grammars |
| 2 | **Meaning** | hover, definition, object names behind ids, symbol search | index, binder, catalogs |
| 3 | **Writing** | completion, signatures, references, events | reverse index, cache |
| 4 | **Checking and changing** | semantic errors, rename, quick fixes, call hierarchy | type checker, control flow |
| 5 | **Project checks** | code rules in editor and build server, baseline, reports | the index outside of the server, configuration, command line |
| 6 | **Unused and untranslated** | unused objects, fields and functions; missing translations; both as rules | one pass over the whole project |
| 7 | **Rule sets** | selected rules: first failures at run time, locking and speed; style last | the rules, measured on CRONUS |

Each milestone is releasable. Order follows dependency: a feature on an unreliable tree or binder would be rebuilt later. What can go wrong: [roadblocks](../docs/roadblocks.md).
