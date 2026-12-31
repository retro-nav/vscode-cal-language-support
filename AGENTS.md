# Working in this repository

VS Code language support for **C/AL** (Dynamics NAV 2018). C/AL is not AL: if you know something from `.al` files, check it here before using it.

Resuming work? Read [`docs/status.md`](docs/status.md) first, and keep it up to date.

## Rules

1. **Docker only.** Never install or run project tools on the host. Entry point: `docker compose --profile tools run --rm <service>`. Only the pipeline runs tests outside of it, on Windows and Mac (ADR 0003).
2. **Evidence before code.** Language behaviour comes from `docs/language`. If it is not there, add a rule first, with its evidence tag if a source proves it. Never give a tag without proof, and never treat an `[OPEN]` rule or one without a tag as proven.
3. **Do not copy** code, text or tests from other C/AL tools. See `docs/decisions/0004-provenance.md`.
4. **No customer data** in fixtures or examples, and nothing from `.cache/`: NAV and CRONUS may not be published.
5. `catalog/*.json` is generated. Change `tools/catalog/` and rebuild.
6. Cite rule IDs in test names. IDs are permanent.
7. A diagnostic that may be wrong is not shown (SEM-100).

## Commands

| Task | Command |
| --- | --- |
| Download Microsoft topics (network, slow) | `docker compose --profile tools run --rm catalog-fetch` |
| Get NAV 2018 data locally (see `tools/product/README.md`) | `product-fetch`, `product-dump`, `product-facts` |
| Prove the rules from CRONUS again | `product-evidence` |
| Rebuild catalogs | `docker compose --profile tools run --rm catalog-build` |
| Check docs: links, IDs, catalog counts | `docker compose --profile tools run --rm docs-check` |
| Install packages (network, once) | `docker compose --profile tools run --rm install` |
| Test, check types, lint; format, and apply safe lint fixes | `test`, `typecheck`, `lint`; `format` |
| Read real C/AL without an error (CRONUS is local only) | `corpus-library`, `corpus-samples` (first `samples-fetch`: network, once), `corpus-exports`, `corpus-cronus`, `corpus-properties` |
| Check what names mean: declarations; every name in real files; every field against NAV's compiler (local only) | `corpus-declarations`, `corpus-names`, `product-binding` |
| Semantic checks find nothing in code that was compiled | `corpus-problems`; in CRONUS `product-binding` for calls, `product-types` for types |
| Rename every name in real files, and back | `corpus-rename` |
| Make mistakes in real files, and repair them with the quick fixes | `corpus-fixes` |
| Count what the warnings find in CRONUS | `product-warnings` |
| Check that completion offers every name that stands in real files | `corpus-completion` |
| Check a whole project in threads, and compare with checking each file alone | `corpus-check` |
| Search as text what is called unused in real files | `corpus-unused` |
| Compare the editor with `cal-check` in real files; run `cal-check` from its image, after `package` | `corpus-editor`; `check-image` |
| Measure the first index of 300 MB; checking all of it | `speed-index`; `speed-check` |
| Measure on 3.5 MB: the parser; the packaged server | `speed`; `speed-server` |
| Rebuild the colour grammar, the code pages, the schema of the rule file and `docs/rules.md`; build the `.vsix`; test it in VS Code | `generate`, `package`, `test-vscode` |
| Record the pictures of the readmes again, into `dist/recordings` | `record`, after `package` |
| Check conformance cases, and that nothing was copied from CRONUS | `docker compose --profile tools run --rm conformance-check` |

## Ways of working

The order is always the same: evidence, rule, case, code, check, review. In Claude Code each step has a skill or agent in `.claude/`; other tools can read the same files.

| To | Use |
| --- | --- |
| settle how C/AL behaves, add or change a rule | skill `cal-rule`, which sends the agent `cal-researcher` to the sources |
| write a conformance case | skill `cal-case` |
| build the next piece | skill `cal-build` |
| run the checks | skill `cal-check` |
| have a finished change reviewed | agent `cal-reviewer` |
| have a readme or a page for users reviewed, as somebody who looks for an answer | agent `docs-reviewer` |
| judge whether a milestone is finished | `/cal-milestone`, started by the owner |

`.claude/settings.json` refuses project tools on the host and edits to `catalog/*.json`, `.cache/` and `corpus/`. Do not work around it.

## Easy to get wrong

- `AND` binds tighter than `=` (EXP-001).
- `{` is structure outside code and a comment inside it (FMT-021).
- Names in property values are unquoted and contain spaces and dots (PRP-002).
- `SubPageLink` and `RunPageLink` read the opposite way from `DataItemLink` (PRP-030).
- `Text`, `Date`, `Code` are often variable names (LEX-011).
- A name in `Rec.SETRANGE(X,X)` is a field first and a variable second (EXP-030).
- In doubt, ask CRONUS: compare the C/AL with its compiled C# (`product-evidence`).
- `AND` and `OR` do not short-circuit (EXP-050). `Rec` exists only in a codeunit's `OnRun` (OBJ-003). Triggers run on temporary records too (OBJ-016).
- Fewer `GET` values than key fields is legal (SEM-053).
- Keywords inside names and captions open no blocks, and brackets in names need not balance (PRP-006, PRP-007).
- The second field of `COPYFILTER` belongs to the surrounding record, not to the receiver (EXP-032); `SETRANGE` on a query takes its columns (EXP-033).
- Before parsing or binding anything, read its cases in `conformance/README.md`.
- Date literals are not always month first (LEX-027).
- A user function hides a platform function of the same name only when the number of arguments fits it (RES-002).
