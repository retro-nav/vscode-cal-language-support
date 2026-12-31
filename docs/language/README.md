# C/AL language specification

What C/AL *is*, independent of any editor feature. Everything the parser, binder and features do must trace back to a rule here.

**Target:** Dynamics NAV 2018 (platform 11). **Tolerated:** objects from NAV 2013 to 2017, and Business Central 13/14, which still used C/AL. **Not C/AL:** AL (`.al`). Forms, Dataports and classic report sections were gone by NAV 2018: we recognise the object header and treat the body as opaque.

## Reading order

| Chapter | Rule prefix | Contents |
| --- | --- | --- |
| [01 Source format](01-source-format.md) | `FMT` | export files, encodings, objects, sections, entries |
| [02 Lexical structure](02-lexical.md) | `LEX` | identifiers, literals, comments, operators, reserved words |
| [03 Types](03-types.md) | `TYP` | data types, how they are written, conversions |
| [04 Expressions](04-expressions.md) | `EXP` | grammar, precedence, sets, calls, option access |
| [05 Statements](05-statements.md) | `STM` | grammar and behaviour of every statement |
| [06 Declarations](06-declarations.md) | `DCL` | variables, text constants, functions, attributes, events |
| [07 Objects](07-objects.md) | `OBJ` | per object type: structure, implicit variables, triggers |
| [08 Property values](08-property-values.md) | `PRP` | the small languages inside property values |
| [09 Name resolution](09-name-resolution.md) | `RES` | what a name refers to |
| [10 Compile-time rules](10-compile-time-rules.md) | `SEM` | what C/SIDE rejects |
| [Open questions](open-questions.md) | `OQ` | what we do not know yet, and how to settle it |

Names, signatures and applicability tables are data, not prose: see [`catalog/`](../../catalog/README.md).

## Evidence

A tag says which source proves a rule. Only a rule tagged `[MS]` or `[PRODUCT]`, or confirmed in C/SIDE, may become an *error* diagnostic. A rule without a tag, or a part marked *from practice*, has no such proof: it is known from practical work with NAV, or is our own decision. It needs a fixture written by us.

| Tag | Meaning |
| --- | --- |
| `[MS]` | documented by Microsoft in the NAV 2018 help; link given |
| `[CORPUS]` | seen in Microsoft's MIT-licensed [cal-open-library](https://github.com/microsoft/cal-open-library) |
| `[PRODUCT]` | seen in NAV 2018 itself: C/SIDE's symbol file, the CRONUS demo database, the C# that NAV compiled from it, or the exports Microsoft ships with it ([how to get it](../../tools/product/README.md)) |
| `[OPEN]` | uncertain or contradictory; has an entry in [open questions](open-questions.md) |

Documentation examples are not proof of syntax: the help contains typos (`HASCONNECTIONTYPE` for `HASTABLECONNECTION`, a missing `END` in the assignment topic). Where the help and compiled code disagree, compiled code wins.

## CRONUS decides

NAV stores two versions of every CRONUS object: the C/AL, and the C# its own compiler made of it. Comparing them shows what the compiler *did*: which variable a name was bound to, in which order operators apply, what is evaluated. This is stronger than any description, so when sources disagree, it decides.

`product-evidence` repeats the comparison for the decisions that matter most and fails if one no longer holds. What it cannot show: what C/SIDE *rejects* (only accepted code is stored), and what the platform's functions do at run time.

Why C/AL needs these decisions at all: [why C/AL is different](why.md).

## Checked against real code

The grammar of chapters 04 to 06 has been run literally over Microsoft's `cal-open-library`: 2,049 functions and 10,778 statements, no failures ([spike](../../tools/spikes/grammar/README.md)). It has also been run over every function body in the CRONUS database: 56,522 bodies and 402,403 statements from tables, pages, reports, XMLports, queries and codeunits, no failures. That database stores code without `VAR` sections and properties by number, so declarations, property grammars and MenuSuite text are still covered only by the smaller corpus.

## Rules are testable

A rule ID is permanent. Each implemented rule has at least one conformance case named after it (see [`specs/README.md`](../../specs/README.md)). To change a rule: change this text, change its cases, then change the code.
