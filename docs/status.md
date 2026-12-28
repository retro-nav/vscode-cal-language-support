# Status and handover

State on 2026-12-28: milestone 1 (syntax) is built and reviewed, **not merged and not released**. It is on the branch `milestone-1`. The audit said **not ready**; its four blockers are removed since, and the audit has to be repeated: see [below](#audit-of-milestone-1). Read this first when resuming; update it when something here changes.

## What we are building

A free, open-source VS Code extension and language server for C/AL in NAV 2018, called *C/AL Language for Dynamics NAV* (`cal-language`). Language understanding comes first, editor features second.

## What exists

| Area | Where | State |
| --- | --- | --- |
| Language rules with evidence | [`docs/language/`](language/README.md) | 10 chapters; the reasons in [why.md](language/why.md) |
| Platform data | [`catalog/`](../catalog/README.md) | generated: 602 functions, 257 properties, 104 system tables and more |
| Requirements | [`specs/product.md`](../specs/product.md) | five milestones; the first in detail in [001](../specs/001-syntax.md) |
| Extension | `packages/core` (parser), `packages/server`, `packages/client` | colours, outline, folding, selection, syntax errors, encodings; tested as a package in VS Code |
| Test cases | [`conformance/`](../conformance/README.md) | 165 cases written; `conformance-check` fails when a rule of milestone 1 has none |
| Ways of working | [`AGENTS.md`](../AGENTS.md#ways-of-working), `.claude/` | 2 agents, 5 skills, permission rules; `conformance-check` checks cases and looks for copied code |
| Other tools and lessons | [`docs/research/`](research/tooling-inventory.md) | features, comparison with other languages, engineering lessons |
| Risks | [roadblocks.md](roadblocks.md) | 13, worst first |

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
| 54 files from 10 public projects, two reports and an XMLport among them | no error, no gap |
| One key in an object of 3.5 MB, through the packaged server until its problems are shown (`speed-server`) | p95 4 ms, anywhere in its code; budget 100 (Q-PER-1) |
| Opening a comment there | p95 10 to 16 ms |
| Outline and folding after a key | p95 64 to 110 ms |
| The parser alone (`speed`) | p95 4 to 30 ms; 640 of 640 edits at random places read only a part |
| Reading the whole object | 130 to 310 ms |

After an edit, only a part is read again. That this gives the same tree as reading everything was compared 538,000 times on the final code, after random edits, without a difference. An earlier run of that kind had missed three faults, which a review then found; its examples are in `edits.test.ts`. Still read in full: the first line of a field or control, the documentation trigger, and every key while a comment *between* functions is open.

## Audit of milestone 1

On 2026-12-28, by `/cal-milestone`: **not ready**. What blocked it, and what happened since:

1. **Q-PER-1 was missed** through the server (p95 121 and 193 ms). Removed: the server no longer waits, and a change between functions or in a name no longer reads the whole object. `speed-server` measures it.
2. **Rules without a case.** Removed: every rule in scope has a case, or [waits for a named milestone](../specs/001-syntax.md#rules-that-wait). `conformance-check` enforces it.
3. **Requirements built but not tested.** Removed: tests for F-DIA-6, F-WSP-2 (the button is pressed in VS Code), F-EDT-1, F-EDT-3 and Q-COR-4.
4. **CI had never run** (`.github/workflows/ci.yml`). Removed: it passes on commit `1f84e65`, as the owner reported. Its first run found a link to a file that only packaging creates.

Accepted or to be decided by the owner:

- Queries and menus: their layout was tested only with our own examples; reports and XMLports hardly more ([roadblock 2](roadblocks.md)). No full NAV export was available, which Q-COR-1 asks for before a release.
- The links in diagnostics lead to the private repository, so users cannot open them before it is public.
- Some planned cases cover only part of their row; the [list](../conformance/README.md#written-but-not-the-whole-row) says which.
- The reading in parts was reviewed; the fixes after that review were tested, but not reviewed again.
- `textConstant` in the core is used only by the cases; it is there for hover in milestone 2.

## Next steps

1. Run `/cal-milestone` again; if it says ready, the owner merges the pull request.
2. Then write the spec of milestone 2 (names, hover, definition). Measure the index early.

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
- Several `test` containers at once disturb each other through the shared cache in `node_modules`; run fuzz seeds one after another.
- After every change to documents or catalogs, run `docs-check` and `conformance-check`.
- Microsoft's *language* topics (operators, statements, data types) are not in `.cache/nav2018-docs`, which has only functions, properties and triggers. Read them online through the links in the chapters.
