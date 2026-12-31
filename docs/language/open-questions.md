# Open questions

Points where the evidence is missing or contradictory. CRONUS and its compiled C# have already answered eight; the rest are about code C/SIDE would *reject* or what the platform does at run time. They need the C/SIDE client, which runs only on Windows; [how to get one](../../tools/product/README.md). Import, compile, note the result, and commit a fixture. Until settled, use the stated behaviour.

| ID | Question | Why open | Until settled | How to settle |
| --- | --- | --- | --- | --- |
| **OQ-01** | Which encoding does an export use outside Western Europe, and is it ever UTF-8? | Microsoft's own samples are 850; third parties report others, and UTF-8 with BOM from NAV 2015 | detect BOM, then valid UTF-8, then the configured code page (default 850; of 850 and 1252 the one in which the accents are letters and not signs; if both fit, 1252 when no byte lies in `0x80`–`0x9F`, without a warning); never re-encode | export one object with ÄŁŠ on machines with two OEM code pages |
| **OQ-03** | May letters such as `Ä` or `š` be unquoted? | help says a–z only; reported in use in Baltic code; none in CRONUS | accept | compile |
| **OQ-05** | Are hexadecimal literals valid? | third-party claim only | lex, mark unknown | compile |
| **OQ-06** | Do `{ }` comments nest? | help says yes, in a loosely worded example | nest, with recovery; report only what is wrong either way (LEX-042) | compile `{ a { b } c }` |
| **OQ-07** | Is `/* */` a comment? | third-party claim only | not a comment | compile |
| **OQ-09** | Is `[5..]` valid in a set? | not in the help, not used in CRONUS | parse, no diagnostic | compile |
| **OQ-10** | Is `Status::2`, or an unknown member, a compile error? | not in the help. C/SIDE has a message for an option that is not allowed (`C/AL_Edit` 266), but it does not say for which. `X::"9"` past the end of the list is reported to exist in compiled code; the digits CRONUS uses this way (`Indent::"0"`) look like member names | no diagnostic | compile |
| **OQ-14** | Do `WITH` members win over locals? Does the implicit `Rec` win over globals? | documented only for AL; CRONUS has no such clash. The other steps are proven (RES-001) | order in RES-001; when both exist, hover shows both | compile with clashing names of different types |
| **OQ-15** | Which type mismatches are compile errors, and which only fail at run time? | help mentions only run-time failure. C/SIDE has one message for impossible conversions when compiling (`C/AL_Edit` 216) and one at run time (`AL_Run` 16), and does not say which types get which. Settled for conditions: SEM-007 | no error diagnostics from SEM-005, 006, 009, 012 | compile one wrong line per rule and record the message |
| **OQ-18** | Does `Worker.RUN(Rec)` call the platform's `RUN` when codeunit `Worker` has its own function `Run` with one parameter? The same for `CurrPage.X`, where `X` is not `LOCAL`. | RES-002 is proven for records and for a `LOCAL` function of a page, and elsewhere only where the number of arguments fits one of the two | show both; no diagnostic on the arguments | compile and run |
| **OQ-19** | Does `SETFILTER` replace `%1` when the text also has `*`, `?` or `@`? And which signs inside the inserted value still work as a filter? | reported not to. Microsoft joins `*` and `%1` through `STRSUBSTNO`, but passes `'@%1'` directly, so at least `@` works. For the second: on 20 lines CRONUS inserts values such as `'@*' + Name + '*'`, and table 1251 takes `(&)` out of a value first, so at least these seem to work | no diagnostic, and no advice to use `%1` for safety | run each combination, with `A\|B`, `A&B`, `(x)`, `1..2`, `a*` and `a'b` as the value |
| **OQ-20** | Does `COUNT()` reach the platform function when the table has a field `Count`? | RES-003 is proven for bare names only | show both; no diagnostic | compile with such a field |
| **OQ-21** | In `PAGE.RUN(0,Entry,Quantity)`, is the field looked up in `Entry` or in the surrounding record? | in the CRONUS calls both are the same record | unknown where they differ | compile |
| **OQ-22** | Can a field that only the request page's `Rec` has (OBJ-036), or the record of an XMLport's element, be named alone in the trigger of a data item or element? | CRONUS always names the record | unknown | compile |
| **OQ-23** | A codeunit has its own `Encrypt(Text)`. Which function does `ENCRYPT(Text)` call from another function of that codeunit: its own, or the platform's? | in codeunit 1266 it is the platform's, but the only two such calls stand inside the function of that name itself. Table 7828 calls its own `Exists(RecordID)` and not the platform's `EXISTS(Text)`; there the type of the argument may have decided | show both; no diagnostic | compile and run |
| **OQ-24** | Can a function and a global variable of one object have the same name? | none of 249 public objects has such a pair, and no source says either | no diagnostic; rename refuses to make one | compile |
| **OQ-25** | Does C/SIDE import and compile `TextConst 'Hello'` or `CaptionML=Hello`, and who sees that text? | no source; the help only describes `ENU=Hello`, and neither CRONUS nor 229 real exports have such a text | no translation is reported as missing for it (DCL-017) | import, compile, export again, and run it in two languages |
| **OQ-26** | Does the AL compiler of NAV 2018 refuse to call a function without `[External]`, or to subscribe to it? | no source (DCL-027) | `[External]` is a reason to keep a function, and its absence proves nothing | compile an extension against NAV 2018 |
| **OQ-27** | Does NAV call a subscriber whose parameter is `VAR` where the publisher's is not, or the other way round? | reported to be skipped without a message, but in CRONUS 22 parameters leave out the publisher's `VAR`, among them those for the approval of customers, vendors and items, and one, in telemetry, adds a `VAR` (DCL-047) | no diagnostic; the quick fix that takes over the publisher's parameters is offered, not urged | run it: one publisher with a `VAR` parameter, one subscriber without, and the reverse |

## Settled

| ID | Question | Answer |
| --- | --- | --- |
| **OQ-02** | Maximum identifier length | 128: LEX-004 |
| **OQ-04** | Is the digit order of date literals fixed? | No: LEX-027 |
| **OQ-08** | Result types of arithmetic | As in the table: TYP-041 to TYP-045 |
| **OQ-11** | Do `AND` and `OR` short-circuit? | No: EXP-050 |
| **OQ-12** | Fields of the system and virtual tables | Known: OBJ-015 |
| **OQ-13** | Fields of nested data items | The innermost: OBJ-032 |
| **OQ-16** | Do triggers run on temporary records? | Yes: OBJ-016 |
| **OQ-17** | May a record field be passed to a `VAR` parameter? | Yes: EXP-022 |

If no C/SIDE is available, these stay open; they must not be quietly promoted to facts.
