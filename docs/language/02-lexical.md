# 02 Lexical structure

*Came here from a message in VS Code? [Which errors there are, and how to switch one off](../features.md#errors).*

Applies inside code: the `CODE` section, trigger bodies, and expression-valued properties. Sources: [Constants](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/c-al-constants), [Variables](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/c-al-variables), [Comments](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/c-al-comments), [Operators](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/c-al-operators), [Reserved words](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/c-al-reserved-words).

## Identifiers

- **LEX-001** `[MS]` Plain identifier: a letter or `_`, then letters, digits or `_`.
- **LEX-002** `[MS]` Quoted identifier: `"…"` with any characters except `"` and a line break. The quotes are not part of the name, so `Name` and `"Name"` are the same.
- **LEX-003** `[CORPUS]` Names and keywords are case-insensitive: `Rec`, `REC`, `rec`. Show the declared spelling; compare folded.
- **LEX-004** `[PRODUCT]` Variables and text constants can have up to 128 characters; the longest in CRONUS has exactly 128. Object and field names are limited to 30.
- **LEX-005** `[OPEN]` [OQ-03](open-questions.md) Whether letters outside a–z may be unquoted. Accept them. From practice: Code written in the Baltic countries uses them unquoted, as in `Mėnuo`.

## Reserved words

- **LEX-010** `[MS]` Microsoft lists 670 reserved words, mostly function and property names ([`reserved-words.json`](../../catalog/reserved-words.json)). `[CORPUS]` Only the words below are truly unusable unquoted: compiled code declares variables named `Text`, `Date`, `Integer`, `Field`, `Key`, `File`, `Object`, `InStream` without quotes.

`[PRODUCT]` C/SIDE writes quotes around `"EVENT"`, `"FUNCTION"`, `"LOCAL"`, `"VAR"`, `"TO"`, `"TEMPORARY"`, `"BREAK"` and `"SECURITYFILTERING"` when they are names, so quote these on insert, although `BREAK` and `FUNCTION` need not be reserved when reading.

```
AND ARRAY ASSERTERROR BEGIN CASE DIV DO DOWNTO ELSE END EVENT EXIT FALSE
FOR FOREACH IF IN LOCAL MOD NOT OF OR PROCEDURE REPEAT TEMPORARY THEN TO
TRUE UNTIL VAR WHILE WITH XOR
```

- **LEX-011** `[CORPUS]` So a type word is a name or a type **by position**: `Date@1000 : Date` declares a variable, and `GetMonth(Date)` uses it. The lexer emits identifiers; the parser decides.
- **LEX-012** `[MS]` `BREAK` is a statement in a loop and a function on `CurrReport`/`currXMLport`. Treat it as an identifier with a contextual meaning (STM-040).
- **LEX-013** `[CORPUS]` Contextual words, reserved nowhere else: `INDATASET`, `RUNONCLIENT`, `WITHEVENTS`, `SECURITYFILTERING`, `SUPPRESSDISPOSE` after a type; `WHERE`, `CONST`, `FIELD`, `FILTER`, `SORTING`, `ORDER`, `UPPERLIMIT` in property values.
- **LEX-014** `[CORPUS]` Directly after `.` a reserved word is a name: a .NET member can be called `Local`, as in `DotNetDateTimeKind.Local` (table 370). CRONUS shows this for `Local` and `Array` only; that it holds for every reserved word is our reading, so that code is not misread.

## Literals

| Rule | Kind | Form | Examples |
| --- | --- | --- | --- |
| **LEX-020** `[MS]` | Integer | digits, up to 2,147,483,647; larger is BigInteger | `0` `50000` |
| **LEX-031** `[PRODUCT]` | BigInteger | digits + `L`; not in the help | `10000L` |
| **LEX-021** `[MS]` | Decimal | digits `.` digits; no thousands separator | `23.7` |
| **LEX-022** `[MS]` | Date | 6 or 8 digits + `D`; `0D` is undefined | `122101D` `12212001D` |
| **LEX-023** `[MS]` | Time | 6 or 9 digits + `T`; `0T` is undefined. `[PRODUCT]` C/SIDE writes milliseconds after a point | `141230T` `141230500T` `235959.995T` |
| **LEX-024** `[CORPUS]` | DateTime | only `0DT`; others use `CREATEDATETIME` | `0DT` |
| **LEX-025** `[MS]` | Boolean | `TRUE` `FALSE` | |
| **LEX-026** `[MS]` | Text | `'…'`, `''` for an apostrophe | `'It''s'` |

- **LEX-027** `[PRODUCT]` The digit order is **not fixed**. The help writes `MMDDYY[YY]`, but the CRONUS database contains `31129998D`, which only makes sense as day, month, year. The order follows the regional settings of the machine that wrote the text `[MS]`. Validate only what is wrong in every order; show an interpreted date only when unambiguous or configured.
- **LEX-028** `[CORPUS]` In `1..5` the dots are the range operator. A number does not consume a `.` that is followed by another `.`.
- **LEX-029** `[MS]` The sign is an operator, not part of the literal.
- **LEX-030** `[OPEN]` [OQ-05](open-questions.md) Hexadecimal literals (`0x1A`) are claimed by third parties and undocumented. Lex as one token; mark unknown.

- **LEX-032** A text in *code* ends on its line. The value of a `TextConst` may contain real line breaks, blank lines included: a mail body is one literal over ten lines. So an unclosed `'` means two things: in a declaration, read on to the closing quote; in a statement, report it and resume on the next line.
- **LEX-033** Digits are `0`–`9` only. `²` and similar characters count as digits in many libraries, and occur in names and captions such as `m²`.

### Inside text

Not lexical, but features need them: `%1`–`%10` placeholders (`STRSUBSTNO`, `MESSAGE`, `ERROR`, `CONFIRM`), `\` line break in messages, `#1####` and `@1@@@@` dialog fields (`Dialog.OPEN`).

## Comments

- **LEX-040** `[MS]` `//` to the end of the line.
- **LEX-041** `[MS]` `{ … }` across lines, inside code only (FMT-021).
- **LEX-042** `[OPEN]` [OQ-06](open-questions.md) The help says block comments nest and run "from the first comment start to the last comment end". Implement nesting. Where that takes in lines that cannot stand in a comment (the next function, `END.`, the next entry) or finds no end, the comment ends at its first `}` instead, and nothing is reported: `{ a { b }` may be correct. If even that takes in such a line, the comment was never closed: report its `{`, and go on reading at that line.
- **LEX-043** `[OPEN]` [OQ-07](open-questions.md) `/* … */` is claimed by third parties; the help lists only the two forms above, and it does not occur in the CRONUS code.
- **LEX-044** `[CORPUS]` `'`, `"` and `//` have no meaning inside a block comment. `{` has none inside a string, a quoted name or a line comment.

## Operators and punctuation

- **LEX-050** `[MS]` `+ - * / = <> < <= > >= := :: .. . , ; : ( ) [ ]` and the words `DIV MOD AND OR XOR NOT IN`.
- **LEX-051** `[CORPUS]` Compound assignment: `+= -= *= /=`.
- **LEX-052** `[MS]` The help lists `@` as a "case-insensitive" operator. It belongs to filter strings (PRP-040), not to expressions. In source text `@` introduces a declaration number (FMT-052).
- **LEX-053** Longest match wins: `:=` before `:`, `::` before `:`, `..` before `.`, `<>` before `<`.
