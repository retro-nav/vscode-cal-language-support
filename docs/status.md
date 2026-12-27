# Status and handover

State on 2026-12-27: research and requirements are done, **no extension code exists**. Next is milestone 1. Read this first when resuming; update it when something here changes.

## What we are building

A free, open-source VS Code extension and language server for C/AL in NAV 2018, called *C/AL Language for Dynamics NAV* (`cal-language`). Language understanding comes first, editor features second.

## What exists

| Area | Where | State |
| --- | --- | --- |
| Language rules with evidence | [`docs/language/`](language/README.md) | 10 chapters; the reasons in [why.md](language/why.md) |
| Platform data | [`catalog/`](../catalog/README.md) | generated: 602 functions, 257 properties, 104 system tables and more |
| Requirements | [`specs/product.md`](../specs/product.md) | five milestones; the first in detail in [001](../specs/001-syntax.md) |
| Test cases to build | [`conformance/`](../conformance/README.md) | 120 described, **none written** |
| Ways of working | [`AGENTS.md`](../AGENTS.md#ways-of-working), `.claude/` | 2 agents, 5 skills, permission rules; `conformance-check` checks cases and looks for copied code |
| Other tools and lessons | [`docs/research/`](research/tooling-inventory.md) | features, comparison with other languages, engineering lessons |
| Risks | [roadblocks.md](roadblocks.md) | 12, worst first |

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
| No style rules in the core | taste mixed with errors costs trust | [inventory](research/tooling-inventory.md#checks) |

## Open

| Question | Needed before | Suggestion |
| --- | --- | --- |
| Start milestone 1? | — | yes; measure the speed of the full parser first |
| Rights to everything learned from practical experience (rules tagged `[OBS]`, inventory, lessons) | publishing | get permission in writing, or prove the rule another way, or remove it |
| Copyright line; none exists yet | publishing | `Copyright © 2026 C/AL Language for Dynamics NAV contributors`: a personal name is not required |
| Marketplace publisher and Git e-mail | the first commit | choose neutral ones if the owner wants to stay private; Git history is hard to clean later |
| Git repository; the folder is not one yet | milestone 1 | create it early: history also shows who wrote the code |
| Oldest supported VS Code version | milestone 1 | |
| Access to C/SIDE on Windows | milestone 4 | settles most of the 11 [open questions](language/open-questions.md) and tests edited files |

## First steps of milestone 1

1. Create the Git repository and the packages `core`, `server`, `client`.
2. Build lexer and parser for one object type, then measure on a 3.5 MB object and on all of CRONUS. Budget: Q-PER in [product.md](../specs/product.md#quality-requirements).
3. Turn the first three groups of conformance cases (64) into tests along the way.
4. Count what the parser does not understand. On CRONUS that number must be 0 (Q-COR-6).
5. Then outline, folding, colours and syntax errors.

## Corrections to make

Found on 2026-12-27 while reading everything; not yet applied. Use `cal-rule` for the rules.

| Where | What |
| --- | --- |
| RES-003 | has no tag, but CRONUS proves it for a bare name: page 6218 on table `Field` uses `TableName` and gets field 3, not the platform function. `NAME` and `CAPTION` are poor examples: they are no `Record` functions. With parentheses it is unknown and needs an open question |
| RES-002 | also holds for record functions: table 6712 has its own `SetFilter` |
| PRP-030 | the direction of `SubPageLink` and `RunPageLink` is tagged `[MS]`, but their help topics do not state it. CRONUS proves the first: a part of page 42 sets field 1 to 36, impossible for the page's own table, where field 1 is an option up to 5 |
| [001](../specs/001-syntax.md), A2 | allows an error node and cites OQ-09, which is about `[5..]`. EXP-011 has settled that comparisons chain, so only the tree is right |
| SEM-009 | tagged `[OBS]`, while EXP-022 states the same as `[MS]` |
| `product-evidence` | the check on `Rec` in `OnRun` is labelled OBJ-001; it proves OBJ-003 |
| [open questions](language/open-questions.md) | "already answered six"; eight are listed |

## Local data

Nothing here is in Git. Without it the documentation still works, but rules cannot be checked again.

| Folder | Contents | Get it again |
| --- | --- | --- |
| `.cache/nav2018-docs` | Microsoft's help topics | `catalog-fetch` |
| `.cache/nav2018-product` | C/SIDE files, CRONUS as C/AL, metadata and C#. **Never publish** | [`product-*` commands](../tools/product/README.md) |
| `corpus/cal-open-library` | Microsoft's MIT-licensed C/AL, the only real text exports we may publish | `git clone https://github.com/microsoft/cal-open-library`, commit `ed9b154` |

## Reading NAV's compiled C#

The best source for "what does this C/AL mean?". Find the function in `objects/<type>-<id>.code`, then the class `<Function>_Scope` in `csharp/<type>-<id>.cs`.

| C# | Meaning |
| --- | --- |
| `GetFieldValueSafe(5, …)`, `SetFieldValueSafe(5, …)` | field number 5 of the record before it. This shows which record a bare name was bound to |
| `base.Parent.x` | a global of the object; `x` alone is a local or a parameter |
| `base.Parent.Rec` | the implicit `Rec` of a table or page |
| `DataError.ThrowError`, `TrapError` | result ignored, so failure stops the code; result used, so it does not |
| `&`, `\|` | `AND`, `OR`: both sides are evaluated |
| `InList…`, `__candidate`, with `&&` and `\|\|` | a list in `IN` or `CASE`, **not** an `AND` or `OR` |
| `new NavRecordHandle(this, 36, true, …)` | a record variable on table 36; `true` means temporary |
| `new ByRef<…>(…)` | an argument passed to a `VAR` parameter |
| `Target.Invoke(19, …)` | a call to function number 19 of another object |
| `_a45_` in a name | the character with code 45, here `-` |

Traps we fell into:

- `LineNo` and `"Line No."` are different names, but look alike once spaces and dots are removed. Compare exact spelling.
- Counting `&&` seemed to disprove EXP-050 until `CASE` lists were recognised. Look at the exceptions before believing a count.
- Accepted code cannot show what is *forbidden*, nor what a platform function does at run time.

## Not repeatable yet

`product-evidence` repeats 12 findings. These were measured once with scripts that were not kept; write a proper check before building on the exact numbers:

- how often Microsoft's code triggers each check ([chapter 10](language/10-compile-time-rules.md#how-often-microsoft-does-it)); a text search, so approximate;
- data items: the inner one wins (OBJ-032);
- parameters named like a field of `Rec`, about 60 functions (RES-001); one of them is in `product-evidence`;
- counts of the forms of translator's notes (DCL-016).

## Practical notes

- Images come from a public mirror, so no Docker login is needed.
- The SQL Server container for CRONUS needs a normal container network. With `network_mode: none` logins hang.
- Microsoft's help site limits the rate. The fetch tool is slow on purpose.
- After every change to documents or catalogs, run `docs-check` and `conformance-check`.
- Microsoft's *language* topics (operators, statements, data types) are not in `.cache/nav2018-docs`, which has only functions, properties and triggers. Read them online through the links in the chapters.
