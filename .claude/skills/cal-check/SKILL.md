---
name: cal-check
description: Run this project's checks (documentation, conformance cases, CRONUS evidence, tests and corpus runs) and explain the result. Use after any change to rules, specs, catalogs, cases or code, and before saying something is done.
---

# Run the checks

Everything runs in Docker. The checks do not depend on each other: run the ones you need **in parallel**, as separate calls in one step.

| Changed | Run |
| --- | --- |
| any document, agent or skill | `docs-check` |
| rules, cases, any example of C/AL | `conformance-check`; it also looks for code copied from CRONUS |
| `docs/language`, `tools/product` | `product-evidence` |
| `tools/catalog` | `catalog-build`, and **after** it `docs-check` |
| code in `packages/` | `typecheck`, `lint`, `test`, `corpus-library`, `corpus-samples`, `corpus-exports`, `corpus-cronus`, `corpus-properties` |
| what reads declarations, builds scopes or binds names: `declaration*.ts`, `object-*.ts`, `scopes.ts`, `unit-reader.ts`, `binder.ts`, `name-*.ts`, `value-binder.ts`, `types.ts`, `platform.ts` | also `corpus-declarations`, `corpus-names`, `product-binding`; with `-e SHOW=40` or `-e NAMES=1` they name what is wrong |
| `completion.ts`, `candidate-names.ts`, `declaring.ts`, `snippets.ts`, `property-*.ts`, `value-reader.ts`, or the server's `completion-*.ts` | also `corpus-completion`; with `-e NAMES=1` it names what is missing |
| the index, or how files are read | after `package` also `speed-index`, alone: it measures the packaged server |
| the parser, folding, outline or server | also `speed`, and after `package` also `speed-server`, each **alone**: other work spoils the numbers. A budget counts through the server (Q-PER-1) |
| how a part is read again after an edit | also `test` with other seeds, one after another: `-e EDITS=250 -e SEED=11`, and more seeds |
| `tools/build`, `tools/encodings` | first `generate`; Git must show no other change |
| `packages/client`, `packages/server` | `package`, and **after** it `test-vscode`, which tests the package and not the source |

```
docker compose --profile tools run --rm <service>
```

`compose.yaml` is the list of services; look there for newer ones, and add a row here when you add one.

## Reading the result

- **Skipped is not passed.** Without `.cache/`, CRONUS checks cannot run. Say so.
- A rule counts as covered by `conformance-check` from its first case. Whether the cases cover the whole row in the list is for you to judge.
- An error on compiled code (`cal-open-library`, CRONUS) is a false error, and blocks (SEM-101, Q-COR-1).
- `product-evidence` failing means a rule lost its proof. Find out why before touching the check.
- Never make a check pass by weakening it, skipping an input or editing a generated file.

Report each check with its result and the numbers it printed.
