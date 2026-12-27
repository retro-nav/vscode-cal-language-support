# Status and handover

State on 2026-12-28: milestone 1 (syntax) is built and reviewed, **not merged and not released**. It is on the branch `milestone-1`. The audit says **not ready**: see [below](#audit-of-milestone-1). Read this first when resuming; update it when something here changes.

## What we are building

A free, open-source VS Code extension and language server for C/AL in NAV 2018, called *C/AL Language for Dynamics NAV* (`cal-language`). Language understanding comes first, editor features second.

## What exists

| Area | Where | State |
| --- | --- | --- |
| Language rules with evidence | [`docs/language/`](language/README.md) | 10 chapters; the reasons in [why.md](language/why.md) |
| Platform data | [`catalog/`](../catalog/README.md) | generated: 602 functions, 257 properties, 104 system tables and more |
| Requirements | [`specs/product.md`](../specs/product.md) | five milestones; the first in detail in [001](../specs/001-syntax.md) |
| Extension | `packages/core` (parser), `packages/server`, `packages/client` | colours, outline, folding, selection, syntax errors, encodings; tested as a package in VS Code |
| Test cases | [`conformance/`](../conformance/README.md) | 116 cases written; `conformance-check` counts what is covered |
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
| Oldest VS Code is 1.100 | the first in which an extension can see and choose a file's encoding | [001](../specs/001-syntax.md) |
| Private repository `retro-nav/vscode-cal-language-support` | the owner's organisation; commits carry no private e-mail address | |
| No style rules in the core | taste mixed with errors costs trust | [inventory](research/tooling-inventory.md#checks) |

## Open

| Question | Needed before | Suggestion |
| --- | --- | --- |
| Rights to everything learned from practical experience (rules tagged `[OBS]`, inventory, lessons) | publishing | get permission in writing, or prove the rule another way, or remove it |
| Copyright line; none exists yet | publishing | `Copyright © 2026 C/AL Language for Dynamics NAV contributors`: a personal name is not required |
| Marketplace publisher | publishing | `retro-nav`, already used in `package.json` but not confirmed by the owner; the account does not exist yet |
| Access to C/SIDE on Windows | milestone 4 | settles most of the 12 [open questions](language/open-questions.md) and tests edited files |

## Measured

On 2026-12-28, in Docker on the owner's Mac. Q-PER in [product.md](../specs/product.md#quality-requirements) has the budgets.

| What | Result |
| --- | --- |
| `cal-open-library` (125 files) and NAV 2018's own exports (41) | no error, no gap, printed back byte for byte |
| All code in CRONUS: 4,656 objects, 21.9 million characters | no error, no gap, about 1 s |
| 118,099 property values rebuilt from CRONUS's metadata | all read as the metadata says |
| One key in an object of 3.5 MB, parser alone (`speed`) | p95 16 to 31 ms in two runs |
| The same through the packaged server, from the edit to the diagnostics | **p95 121 and 193 ms in two runs: over the budget of 100** (Q-PER-1). 60 ms of it is the server's own pause (`PAUSE`) |
| The same while a comment is open | p95 268 and 382 ms |
| Reading the whole object | 170 to 290 ms |

The measurement through the server was made once, with a script that was not kept.

## Audit of milestone 1

On 2026-12-28, by `/cal-milestone`: **not ready**. All checks pass; these block it, worst first:

1. **Q-PER-1 is missed** when measured to the diagnostics. `speed` measures only the parser, so it did not show this.
2. **Rules without a case.** 74 rules in the scope of [001](../specs/001-syntax.md) have none. About half concern meaning and belong to later milestones; the others are syntax the parser relies on, such as literals (LEX-021 to 028, 031), compound assignment (LEX-051), `WITHEVENTS` handlers (DCL-045) and `ASSERTERROR` (STM-050). CRONUS reads without an error, which does not prove that the tree is right. The spec must say which rules it means.
3. **Requirements built but not tested:** switching a diagnostic off and its link (F-DIA-6), the button that reopens a file in the right encoding (F-WSP-2), indentation, pairs and word selection (F-EDT-3), `//#region` (F-EDT-1), drive letters and network shares (Q-COR-4).
4. **CI has never run** (`.github/workflows/ci.yml`); it starts with the pull request.

Accepted or to be decided by the owner:

- Reports, queries, XMLports and menus: their layout was tested only with our own examples ([roadblock 2](roadblocks.md)). No full NAV export was available, which Q-COR-1 asks for before a release.
- The links in diagnostics lead to the private repository, so users cannot open them before it is public.
- Some planned cases cover only part of their row; the [list](../conformance/README.md#written-but-not-the-whole-row) says which.
- The fixes after the review were not reviewed again.
- `textConstant` in the core is used only by the cases; it is there for hover in milestone 2.

## Next steps

1. Remove the four blockers above.
2. Open the pull request, see CI pass, run `/cal-milestone` again.
3. Then write the spec of milestone 2 (names, hover, definition). Measure the index early.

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

`product-evidence` repeats 14 findings. These were measured once with scripts that were not kept; write a proper check before building on the exact numbers:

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
