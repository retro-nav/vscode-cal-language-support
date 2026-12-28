# 001 Syntax

Milestone 1. Turns text into a complete, lossless syntax tree, and everything that needs only that.

**Requirements:** F-HL-1, F-NAV-6, F-DIA-1, F-DIA-6, F-EDT-1, F-EDT-2, F-EDT-3, F-REF-2, F-WSP-1, F-WSP-2, F-WSP-3, F-WSP-13, Q-COR-1 to 3, Q-PER-1, Q-OPS-1 to 4.
**Rules:** all of `FMT`, `LEX`, `EXP-001` to `012`, `STM`, `DCL`, `PRP`, except [those that need more than syntax](#rules-that-wait). No name is resolved here.

## Behaviour

1. **Every character belongs to one token or trivia.** Printing the tree gives the input, for broken input too.
2. **The lexer is told where it is.** Section and property decide the mode: structure, code, caption text, formula, raw layout (FMT-021, PRP-001).
3. **Property values are parsed by kind** into typed nodes: formula, relation, view, link, permission, option list, language list, expression, trigger body. An unknown property stays text.
4. **Errors stay local.** A broken function does not affect the next; a broken entry does not affect the next. Recovery points: `PROCEDURE`, `EVENT`, section headers, entry starts, `;`, `END`.
5. **One mistake, one error**, placed where the user must act.
6. **Editing is incremental** at function and entry level: a change inside one body re-parses that body only. A change between functions, or to a function's name or end, re-parses from two functions earlier to the next one that begins as before. A change to the first line of an entry or to a property of the object re-parses its section. Many changes at once re-parse everything, once. The result is always the tree that a full parse gives.
7. **The tree knows what is missing**: an absent `END` is a node of width zero, so later features need no null checks.

## Acceptance

| # | Given | Then |
| --- | --- | --- |
| A1 | every C/AL object in `cal-open-library`, every NAV 2018 sample export, and the public projects in [`tools/samples`](../tools/samples/sources.json) | no errors; prints back byte for byte |
| A15 | every code listing in the CRONUS database (local) | no errors |
| A2 | `IF a = 1 AND b = 2 THEN` | tree is `(a = (1 AND b)) = 2`, since comparisons chain (EXP-011); never `(a = 1) AND (b = 2)` |
| A3 | `IF x THEN y; ELSE z;` | exactly one error, on the first `;`; the `ELSE` branch is still in the tree |
| A4 | `CASE a OF 1: IF b THEN c; ELSE d; END` | `ELSE` belongs to the `CASE` |
| A5 | `{` in `FIELDS`, in a function body, in a caption | structure, comment, text |
| A6 | `CalcFormula=Sum("Cust. Ledger Entry".Amount WHERE (Customer No.=FIELD(No.)))` | formula node with table, field, one filter; names without quotes keep their spaces and dots |
| A7 | `CaptionML=[ENU=Begin, end or else;DEU=…]` | two texts; no keyword tokens |
| A8 | a variable named `Date` of type `Date`, used as an argument | two names and one type |
| A9 | delete any single token from a valid object | no crash; functions and entries after the damaged one are unchanged; at most one error for an entry |
| A10 | a CP850 file with `Å`, opened and saved | bytes unchanged; the outline shows `Å`. VS Code opens `.txt` as plain text first: there a warning offers the right encoding, and once `cal.encoding` is set it is used without asking |
| A11 | one character typed anywhere in a 3.5 MB object, in code, fields, properties and documentation | errors updated within 100 ms at p95, measured through the packaged server (`speed-server`) |
| A12 | outline of a table, page, report, XMLport, query | fields, keys, controls, data items, elements nested by the indent column; functions and triggers listed |
| A13 | a `.txt` or `.nav` file without an object header | not claimed |
| A14 | install the `.vsix` on a clean VS Code, offline | all of the above works |

All cases in the first three groups of the [conformance list](../conformance/README.md) pass as well.

## Rules that wait

These rules are in the groups above, but the tree alone cannot show them. `conformance-check` fails when a rule has neither a case nor a row here, and when it has both.

| Rule | Milestone | Needs |
| --- | :-: | --- |
| DCL-001 | 2 | scopes |
| DCL-003 | 2 | hover that says *by value* or `VAR` |
| PRP-032 | 2 | what `Rec` means on a control |
| PRP-052 | 2 | captions in hover |
| DCL-004 | 3 | the first edit that adds a declaration (F-CMP-6) |
| DCL-031 | 3 | references from attributes |
| DCL-040 | 3 | publishers and subscribers (F-NAV-3) |
| DCL-041 | 3 | the same |
| DCL-042 | 3 | the same |
| DCL-043 | 3 | the same, with the catalog of trigger events |
| DCL-044 | 3 | the same |
| DCL-046 | 3 | the same |
| DCL-047 | 3 | the same |
| DCL-002 | 4 | the flow of values |
| DCL-015 | 4 | comparing texts between languages (F-TRN-2) |
| DCL-022 | 4 | semantic errors |
| DCL-026 | 4 | the flow of values |
| DCL-032 | 4 | unused code (F-DIA-3) |
| FMT-061 | 4 | placing a comment (F-DIA-7) |
| LEX-004 | 4 | checking a new name (F-REF-1) |
| PRP-016 | 4 | types |
| PRP-040 | 4 | reading filter texts |
| STM-013 | 4 | types |
| STM-042 | 4 | the flow of values |
| STM-043 | 4 | the flow of values |
| FMT-002 | 1 | VS Code: tested in `test-vscode` (F-WSP-3) |
| LEX-043 | — | an answer to [OQ-07](../docs/language/open-questions.md) |

## Work order

1. Repository skeleton: packages, containers for build, test and packaging, CI script, conformance runner.
2. Encodings and source text (FMT-003, FMT-004).
3. Lexer with modes, then objects, sections, entries, property lists.
4. Expressions and statements, declarations.
5. Property value grammars.
6. Recovery, incremental parsing, fuzzing.
7. Server and client: outline, folding, selection, diagnostics.
8. TextMate grammar, language configuration, packaging.

## Decided on the way

- Oldest VS Code: 1.100, the first in which an extension can see and choose the encoding of a file.
- Publisher: `retro-nav`, like the organisation on GitHub. The owner has not confirmed it or created the account.
