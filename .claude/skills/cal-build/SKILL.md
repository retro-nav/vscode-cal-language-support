---
name: cal-build
description: Implement the next slice of the C/AL extension, cases first, from requirement to reviewed result. Use when asked to continue, start or work on a milestone, a requirement (F-…, Q-…), the lexer, parser, binder, server or client.
argument-hint: "[requirement, rule IDs or slice; empty for the next one]"
---

# Build one slice

Slice: $ARGUMENTS

1. **Choose.** Read [status](../../../docs/status.md) and the spec of the current milestone. Without a request, take the first unfinished step of its work order. A slice is small enough to finish and review in one go. Say which requirement and rule IDs it covers. If a decision listed as open in the status blocks it, ask.
2. **Read** the rules, their reasons in [why.md](../../../docs/language/why.md), and the relevant part of the [engineering lessons](../../../docs/research/engineering-lessons.md). Missing or doubtful behaviour goes through `cal-rule`, never straight into code.
3. **Cases first**, with `cal-case`. See them fail.
4. **Implement**, following [ADR 0001](../../../docs/decisions/0001-implementation-language.md):
   - what is not understood becomes a visible node; count it (Q-COR-6);
   - what is unknown stays silent (SEM-100);
   - no parser from `tools/spikes`: that code is throwaway;
   - every build and test step is a service in `compose.yaml`; dependencies as in [ADR 0003](../../../docs/decisions/0003-docker-only-toolchain.md) and [ADR 0005](../../../docs/decisions/0005-licence.md).
5. **Prove it** with `cal-check`. A failure on CRONUS or `cal-open-library` is our bug, or a wrong rule; never an exception to add for one object. Turn each one into a minimal case of our own.
6. **Review.** Give the `cal-reviewer` agent the changed files and the IDs. Fix what is proven, and check what is suspected.
7. **Record** in the status: what exists now, numbers measured, decisions, and the next step. Correct lines that are no longer true instead of adding below them.

Finish with what works, what was measured, and what is not done.
