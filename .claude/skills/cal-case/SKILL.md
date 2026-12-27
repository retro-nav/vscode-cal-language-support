---
name: cal-case
description: Write conformance cases for C/AL language rules. Use when implementing a rule, when a bug in reading C/AL is found, or when asked for tests or fixtures for a rule ID.
argument-hint: "[rule IDs]"
---

# Write conformance cases

Rules: $ARGUMENTS

Format and naming are in [specs/README.md](../../../specs/README.md#conformance-cases); the planned cases and their reasons in [conformance/README.md](../../../conformance/README.md).

1. Read the rule in full, and its row in the list. If the rule is not clear enough to predict the result, use the `cal-rule` skill first.
2. Write `input.txt`: the smallest object that shows the rule, invented by us. Real objects from NAV, CRONUS or a customer are not a starting point, not even with the names changed. `cal-open-library` may be used, with its licence notice.
3. **Write `expected.json` by hand from the rule, before running the program.** Never paste the program's output: it would confirm its own mistake.
4. Add the likely misreading as a case of its own. Choose input on which the wrong reading gives a *different* result: the same field name in both tables for a link's direction, clashing names for scopes.
5. If the rule is `[OPEN]`, add `"assumes": "OQ-…"`.
6. For encodings and line endings the bytes are the test. Write them with a script and check them with `xxd`; editors and Git change them. Once there is a Git repository, `.gitattributes` must mark `conformance/**/input.txt` as `-text`.
7. Run `docker compose --profile tools run --rm conformance-check`, then the tests. A new case for missing behaviour must fail first, for the expected reason.

If a case and the program disagree, the rule decides. If the rule itself looks wrong, stop and use `cal-rule`; do not adjust `expected.json` to pass.
