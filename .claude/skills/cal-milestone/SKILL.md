---
name: cal-milestone
description: Audit whether the current milestone of the C/AL extension is really finished, and what drifted from the plan.
argument-hint: "[milestone number]"
disable-model-invocation: true
---

# Audit a milestone

Milestone: $ARGUMENTS (empty: the current one in [status](../../../docs/status.md))

Judge by evidence you see now, not by what the status claims.

1. **Requirements.** List every requirement of the milestone in [product.md](../../../specs/product.md) and every acceptance row in its spec. For each: *proven* (name the test), *not proven*, or *missing*.
2. **Rules.** Compare the rules the spec lists with the output of `conformance-check`.
3. **Checks.** Run `cal-check` in full, CRONUS included, and measure the Q-PER budgets that apply. Repeat a measurement near its limit.
4. **Drift.** Look for: work that belongs to no requirement; requirements quietly dropped; style rules in the core; rules promoted without proof; numbers in documents that are no longer true.
5. **Risks.** Go through [roadblocks](../../../docs/roadblocks.md): what is due at this milestone, what is new, what is gone.
6. **Definition of done** in [specs/README.md](../../../specs/README.md#definition-of-done).

Report *ready* or *not ready* first, then what blocks it, worst first. Update status and roadblocks with what you found. If it is ready, draft the detailed spec of the next milestone, in the form of [001](../../../specs/001-syntax.md), and let the owner decide.

Publishing, tagging and pushing are the owner's decisions.
