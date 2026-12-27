# Spike: does the written grammar match real C/AL?

`check.ts` follows the EBNF in [expressions](../../../docs/language/04-expressions.md), [statements](../../../docs/language/05-statements.md) and [declarations](../../../docs/language/06-declarations.md) literally, and runs it over exported objects. It tests the *document*, and is not a start for the product parser: it stops at the first error in each code part.

Result on [cal-open-library](https://github.com/microsoft/cal-open-library), 2026-12-26: 125 objects, 2,049 functions, 162 triggers, 10,778 statements, 20,825 expressions, **0 failures**.

The first run failed in three places, and each taught us something the help does not say: BigInteger literals end in `L` (LEX-031), a function may lack its number (DCL-024), and a trigger body may contain blank lines (FMT-032).

`check-listing.ts` runs the same grammar over the [CRONUS](../../product/README.md) listings: 56,522 bodies, 402,403 statements, 607,533 expressions, **0 failures**. Its first run found one more gap: comparisons can be chained (EXP-011). The 41 shipped exports found another: a return value's name may carry a number (DCL-021).

What it does not show: that the *tree* is right (precedence), that wrong code is rejected, or that property grammars are correct. Text exports of reports, queries and MenuSuites occur in none of these corpora.

```
docker run --rm --network none -v "$PWD":/work:ro -v <corpus>:/corpus:ro -w /work \
  public.ecr.aws/docker/library/node:24-bookworm-slim node tools/spikes/grammar/check.ts /corpus
```
