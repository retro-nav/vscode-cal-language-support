---
name: cal-rule
description: Settle a question about C/AL and record it as a language rule with evidence. Use when a needed behaviour is not in docs/language, a rule looks wrong or contradicts real code, an open question may have an answer, or someone claims "C/AL does X".
argument-hint: "[question, rule ID or OQ ID]"
---

# Settle a rule

Question: $ARGUMENTS

1. **Read what exists**: the rule, its chapter, [open questions](../../../docs/language/open-questions.md) and [why.md](../../../docs/language/why.md).
2. **Get evidence.** Give the `cal-researcher` agent the question, neutrally worded: ask "which wins, A or B?", not "confirm that A wins". For a single look-up, search yourself.
3. **Check the deciding evidence yourself** before writing. Open the one place it rests on.
4. **Write it down:**

   | Result | Do |
   | --- | --- |
   | proven by Microsoft's help | `[MS]` with a link |
   | proven by CRONUS or its C# | `[PRODUCT]`, and add a check to [evidence.ts](../../../tools/product/evidence.ts) so that it can be proven again |
   | seen in `cal-open-library` | `[CORPUS]` |
   | reported, but in no source | `[OBS]` |
   | contradictory, or only C/SIDE can tell | `[OPEN]`, with an entry in open questions: safe behaviour until then, and how to settle it |
   | an open question is answered | move it to *Settled* and point to the rule. Search the project for its ID and correct every place that still calls it open |

   Use the next free number of the prefix. IDs are never reused or renumbered. If the result surprises people coming from Pascal or AL, add it to `why.md`.
5. **Follow the change**: the rule's row in [conformance](../../../conformance/README.md), its cases, then code and `catalog` sources that rely on the old text.
6. **Run** `docs-check`, and `product-evidence` if a check was added, in parallel. A new check must also be able to fail: break its expectation once and see it.

Only names, numbers and yes/no answers may leave `.cache/`. Write examples yourself.
