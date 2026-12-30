# Conformance cases to build

Each row is a mistake that is easy to make when reading C/AL, and usually silent: a wrong colour, a missing reference, a false warning. The last column says what goes wrong without the case.

Case format and naming: [`specs/README.md`](../specs/README.md#conformance-cases). Examples here are shortened; the real ones are written by us, against the rule. The first three groups exist for milestone 1, as far as they need no resolved names; the others follow with the features they protect.

## Keys of `expected.json`

Written by hand from the rule. What is not mentioned is not checked, except `problems` and `gaps`: without them there must be none.

| Key | Meaning |
| --- | --- |
| `assumes` | the open question this result depends on |
| `encoding` | the encoding that must be detected |
| `problems` | line and code of every reported problem, in order: `"16 missing-semicolon"` |
| `gaps` | number of parts that are not understood |
| `shapes` | piece of source → how it is read, everywhere it occurs in the file. Each operation stands in brackets: `a = 1 AND b = 2` → `((a = (1 AND b)) = 2)`. Other nodes have labels: `T<…>` a table, `E<…>` a data item, element or table (PRP-031), `F<…>` a field, `O<…>` an option member, `L<…>` a text in one language, `Set<…>` an assignment; the full list is in [`shape.ts`](../packages/core/test/shape.ts) |
| `nodes`, `absent` | kind and exact text of nodes that must, or must not, exist. A kind alone means *any of it* |
| `outline` | the complete outline, one line for each item |
| `folds` | lines that fold, counted from 1 |
| `constants` | variable → its texts, as `ENU=…` (DCL-010 to 013) |
| `names` | a whole line of source → what each name in it means, in order: `parameter Name`, `VAR parameter Name`, `field Boat.Name`, `function Boat.Repaint`, `platform SETRANGE`, `option Motor=1`, `object Table 50000`, `word` for one that only introduces the next, `unknown table` when we cannot see enough, `unknown rule` when the rules leave it open, `nothing` when we can and it is not there. `, hides …` is what it would mean otherwise, `declares …` that the name is given here, `, unsure` that an earlier scope could not be seen (RES-004) |
| `writes` | a whole line of source → the names in it that get a new value |
| `uses` | a name in the same words → the lines of all its uses, and of no others |
| `semantic` | line, code and name of every problem that needs the meaning of names (SEM), in order: `"24 too-few-arguments Moor"`. `[]` means there must be none |
| `shown` | the same for what users see beside the errors of syntax: only proven rules, and without what a comment silences. Code rules are among them, all switched on |
| `faded` | the same for code without effect, which is no mistake (SEM-090 to 092) |
| `types` | an expression, as it is written → its type, everywhere it occurs; empty when it is not known (TYP-040 to 050) |
| `languages` | with `shown`: the languages that the project names in its rule file (DCL-017) |
| `impossible` | line, code and source of every pair of types that does not go together, in order. Measured, and not shown to users ([OQ-15](../docs/language/open-questions.md)) |
| `rename` | replaces the first `from` by `to`; all other bytes must stay (FMT-060) |

## Written, but not the whole row

A case with the rule's number exists for these rows, and `conformance-check` counts them. This part of them has no case.

| Rule | Missing |
| --- | --- |
| OBJ-072 | several layers: order, inserts, unknown nodes, merged captions |
| FMT-022 | `WORDLAYOUT` |
| PRP-051 | minimum and maximum: the value is one text |

Tested through the server instead, because they need names: OBJ-082 when hovering (`names.test.ts`), EXP-040 for objects (B7, C6), DCL-016 for placeholders (C10).

## Text and tokens

| Rule | Case | Why |
| --- | --- | --- |
| FMT-003 | the same object as UTF-8 with BOM, UTF-16, 850 and 1252, with letters from each | captions turn to garbage, and saving makes it permanent |
| FMT-003 | byte `0x81` (`ü` in 850, undefined in 1252) and a text whose only accents lie in `0x80`–`0x9F` | tells 850 from 1252 |
| FMT-004 | CR LF, LF and lone CR files; an edit in each | mixed line endings, wrong line numbers |
| FMT-005 | `0x1C` and `0x1D` inside a caption | every position after it is a line off |
| FMT-012 | `OBJECT [Table 50000 Item ]` and `OBJECT Report 50000 Import [Discount %]` | the second loses part of its name |
| FMT-022 | a layout with and without its `END_OF_RDLDATA` line, containing `}` and `BEGIN` | the `CODE` section after it is lost |
| FMT-033 | `Import::OnAfterInsertRecord=VAR …` | taken for an option |
| FMT-051 | history text between `BEGIN {` and `} END.` with quotes and keywords | documentation parsed as code |
| FMT-052 | `EVENT Ping@-17::Ready@2();` | negative number |
| FMT-060 | change one name in a CRLF file, compare all other bytes | import shows changes nobody made |
| LEX-005 | `Mėnuo := 1;` | letters outside a–z become errors |
| LEX-011 | `Date@1 : Date;`, then `Date := TODAY;`, `F(Text,Code)`, `Rec.Type`, `FORMAT(TIME)` | the whole statement is lost, and with it every later answer |
| LEX-020 | `0D`, `0DT`, `0T`, `99991231D`, `1..5`, `0D..ToDate` | the range eats the number |
| LEX-032 | a `TextConst` over ten lines with blank lines and `e-mail: x@1`; an unclosed `'` in a statement | the mail body becomes code, or the rest of the file becomes a text |
| LEX-033 | `m²` in code and in a caption | crash when converting the "digit" |
| LEX-041 | a brace comment alone on its lines, beside code, and containing `'` | |
| LEX-053 | `a:=b..c<>d`, `x+=1` | |

## Objects and properties

| Rule | Case | Why |
| --- | --- | --- |
| FMT-032 | `OnValidate=BEGIN … END;` followed by `CaptionML=` in the same entry; `;` and blank lines in the body | the body is cut, or swallows the next property |
| FMT-034 | `ActionList=ACTIONS { … }` followed by `SourceTable=` | properties after the actions vanish |
| FMT-035 | `ToolTipML=[ENU=The company's name. For example, Inc.;…]` | the apostrophe opens a text and eats the entries below |
| FMT-040 | an entry with columns wider than normal; the last property without `;` | |
| PRP-006 | a field `Default Shipping Address (Exte` followed by two more | both disappear |
| PRP-007 | fields `End Date`, `Depr. until FA Date`, `Var. Code`; member `Title Case`; caption `Var. Phys. Inventory` | hundreds of lines swallowed by a block that never opened |
| PRP-007 | a trigger in which `// CASE x OF` is commented out line by line | as above |
| PRP-002 | names `G/L Account No.`, `Ship-to Address`, `Discount %`, `Mix & Match No.`, `Amount (LCY)`, `Tolerance (+)` in every kind of property | false "field does not exist" |
| PRP-008 | each row of the table in PRP-008 | reference to a table that does not exist |
| PRP-010 | `Sum`, `Exist` without a field, `-Sum`, a filter on a field called `Lookup Type` | a name read as an aggregation |
| PRP-011 | `IF (…) "G/L Account" ELSE IF (…) "Bank Account".No. WHERE (…)` | only the first table is found |
| PRP-013 | `WHERE (Customer No.=FIELD(Customer Filter))`, with both tables having a `Code` field | the right name on the wrong table |
| PRP-020 | `SORTING(…)` only, `WHERE(…)` only, all three parts | half the views are ignored |
| PRP-021 | `DataItemTableFilter=Quantity=FILTER(>0),Type=CONST(Sale)` | |
| PRP-030 | the same field name in parent and child table, for each of the five link properties | direction mistakes stay invisible unless names clash |
| PRP-031 | a grandchild with `DataItemLinkReference` naming the grandparent | resolves against the parent |
| PRP-031 | `LinkFields=Field3=FIELD(Field7)` with `LinkTable` | numbers never match names |
| PRP-033 | `SourceField=` with the element's variable name, and with the table's name | only one of them works |
| PRP-005 | `LookupPageID=Page22` and `LookupPageID=Customer List` | |
| PRP-053 | caption list shorter and longer than the option list | |
| PRP-054 | `[ ,Invoice,,Credit Memo]` | every ordinal is wrong by one |
| OBJ-030 | an unnamed data item used by table name | |
| OBJ-072 | three layers read in the wrong file order; two inserting after one node; a deleted node; an unknown node; a caption added for one language | menu order, lost translations |

## Statements and declarations

| Rule | Case | Why |
| --- | --- | --- |
| EXP-001 | `a = 1 AND b = 2` and with parentheses | the most common wrong assumption about C/AL |
| EXP-001 | `NOT a AND b`, `a OR b AND c`, `x DIV 10 MOD 3`, `-x * 2` | |
| EXP-011 | `a < 0 = b` | real code that some parsers reject |
| EXP-051 | `Kind IN [Kind::A,Kind::B..Kind::D]` as condition, as assigned value and in a `CASE`; references to every name in it | 1,172 sets in CRONUS. Where they are not parsed, fields used only there are reported as unused |
| STM-021 | `FOREACH Node IN List DO …` | the loop variable and the body are lost |
| STM-040 | `CurrReport.BREAK;` beside `BREAK;` | a keyword after the dot: the statement is dropped, 906 times in CRONUS |
| EXP-020 | `Names[i]`, `Lines[i].Amount`, `Handlers[i](1)` | the statement is dropped |
| EXP-030 | `X.SETRANGE(Name,Name)`, one a field, one a parameter | |
| EXP-040 | `Kind::" "`, `Rec."Doc. Type"::Order`, `PAGE::"Customer Card"` | the third is an object, not an option |
| STM-002 | `IF x THEN y; ELSE z;` | |
| STM-003 | `IF a THEN REPEAT … UNTIL b ELSE …` | the condition swallows the `ELSE` |
| STM-010 | a `CASE` inside a `CASE` branch, followed by more outer branches | the inner `:` ends the outer branch |
| STM-011 | an `IF` as last statement before the `ELSE` of a `CASE` | |
| STM-020 | `FOR i := a TO b` counts as writing `i` | "never assigned" |
| STM-041 | `EXIT(STRSUBSTNO(…))` | nothing inside is checked or found |
| — | a text joined from 1,200 parts with `+` | stack overflow: walk trees without recursion |
| DCL-011 | `ENU="A: %1; B: %2"`, `ENU="say ""no"""` | the text is cut at `;`, and arguments are reported as too many |
| DCL-012 | a note containing `%1` before the first language | the note is shown as the message |
| DCL-014 | a constant without value, followed by one with | the first takes the second's text |
| DCL-016 | each form of note, and prose that must not match | |
| DCL-017 | a constant, a caption and an option caption that lack a language; a locked text, one without a word, one without a language | a text that nobody should translate is reported in every project |
| DCL-021 | `) Result@1000 : Boolean;`, with bare `EXIT` | reported as missing return value |
| DCL-030 | attributes on their own line, on the same line, with empty arguments; `x[1] := y[2];` | |
| TYP-020 | `ARRAY [2] OF TEMPORARY Record 18` | the variable loses its type, and all its uses are lost |
| OBJ-082 | hovering `Code[20]`, `Text250`, `Code20` | "table 20 not found" |

## Names and references

Every case asks the same question from **each** position where the name occurs. All must give the same answer.

| Rule | Case | Why |
| --- | --- | --- |
| RES-001 | the same local name in two functions; a parameter and a global with the same name but different options | the last one found wins, everywhere |
| STM-030 | a bare field, function and platform function inside `WITH`, nested `WITH`, `WITH` on a codeunit; in an object that has its own `Rec` with the same field | the use is booked on the wrong table, and the right field is reported as unused |
| OBJ-003 | `Rec` and a bare field in `OnRun` of a codeunit, and in another function | offered where it does not exist |
| OBJ-032 | two nested data items with a field of the same name | |
| RES-002 | a table function named like a platform function, called without owner | |
| RES-010 | `Rec.Code`, `Rec."Code"`, `Code` in the table, on its page, in a codeunit with `TableNo` | the unquoted field is recorded as a function |
| RES-014 | `Buffer[1].Amount := 0;` | no answer for arrays of records |
| RES-015 | `"G/L Account"."Income/Balance"` in a column outside that data item | only the part after the dot resolves |
| RES-022 | `CreatePer::Location` beside `DATABASE::Location` | |
| RES-023 | each position listed there | |
| RES-004 | `X.SETRANGE("No.")` where the table is missing | invents an error |
| OBJ-080 | cursor on number and on name in `OBJECT Table 18 Customer`, and on both words of `Record 18` | the header answers nothing |
| PRP-002 | cursor on each word of `Calc. Pmt. Disc. on Cr. Memos` | only one-word names work |
| OBJ-034 | a column used in the layout, and as `…Caption` | rename breaks the report |
| RES-030 | an object that is unnamed, only declared, run by `PAGE.RUN(50000)`, and passed to a function | |
| RES-031 | a subscriber, a publisher with subscribers, an add-in handler, `Subtype=Upgrade` | recommended for deletion although in use |
| OBJ-053 | a column without a name, and one that counts | *Q.Full_Name* is "not a member" |
| PRP-034 | a part with `ProviderID` whose link names a field that only the other part's table has | resolved in the page's table: a wrong field, or none |
| RES-004 | `SourceField=Ghost::No.` where the element is named after a table that is not here | "not found" |
| OBJ-015 | a relation to `AllObjWithCaption."Object ID"` | "not found", or a jump to the wrong field |

## Must stay silent

Correct code that careless checks report. Each belongs to the rule it protects.

| Rule | Correct code |
| --- | --- |
| SEM-008 | two objects in one file that declare the same function name with different parameters; `EVALUATE(Decimal,Text)` where `Text` and `Decimal` are variables |
| SEM-053 | `Setup.GET;`, `Item.GET(RecordIdVariable)` |
| SEM-057 | `MESSAGE('Discount is 50% today')`; word order that swaps `%1` and `%2`; `%1 of %1` against `%1` |
| SEM-062 | `COPYSTR(x,1,10)` into `Code[10]`; a `Decimal` target |
| SEM-063 | `IF NOT GUIALLOWED THEN EXIT;` before the `CONFIRM` |
| SEM-064 | `'''' + Name + ''''`; `'''O Brien'''` |
| SEM-065 | `SETFILTER(Name,'*Adatum*')`; `STRSUBSTNO('*%1*',x)` |
| SEM-069 | a flag set in only one branch; a sum read in the first round of a loop; a variable filled through a `VAR` parameter; `C[1] := 10;` on a text |
| SEM-070 | `Rec.MARKEDONLY := TRUE; Rec.MODIFYALL(…)` |
| SEM-082 | `IF NOT Rec.FINDSET THEN EXIT; REPEAT … UNTIL Rec.NEXT = 0;` |
| SEM-067 | relations to system tables; to tables by number; to tables outside an incomplete workspace |
| DCL-032 | unused parameters of publishers, subscribers and handlers |
| STM-004 | `IF Rec.INSERT THEN;` |
| OBJ-016 | `TempRec.INSERT(TRUE)` |
| SEM-050 | a FlowFilter field used to hold a value |
| EXP-023 | `Cust.GET(No);` without using the result |
| EXP-050 | nested `IF`s that could be one `AND` |
| RES-030 | a text constant used only in a column's `SourceExpr`; a caption that merely contains a variable's name does **not** count |

## Editor behaviour

Tested through the protocol, not only through the core.

| Feature | Case | Why |
| --- | --- | --- |
| Q-COR-4 | `file:///c%3A/My%20Files/x.CAL`, `file://server/share/x.CAL` | on Windows nothing works except diagnostics, and nothing says why |
| Q-COR-4 | an emoji before the word on the line | columns count UTF-16 units |
| F-NAV-1 | a name that cannot be resolved returns *nothing*, never line 1 of the right file | a wrong jump looks like an answer |
| F-NAV-5 | an unresolved name returns an *empty list*, not null | the editor falls back to matching words |
| F-NAV-1 | every column of `Record 18`, including the space | the link flickers |
| F-HL-2 | a member with three words is one token; `Rec.Amount := 1` marks `Amount` as written; no token crosses a line | |
| F-HL-1 | captions with `AND`, `OR`, `END`; a field `"End Date"` | keywords flash inside texts until the server answers |
| F-CMP-1 | accept `"No."` at `SETRANGE(│)`, `SETRANGE("│`, `SETRANGE("│")`, `SETRANGE("N│")` | doubled or missing quotes |
| F-CMP-6 | `Total@1000 : │` offers types; `Rec."Doc. Type":│` does not | a type list in the middle of `::` |
| F-CMP-3 | `Rec` in a codeunit with `TableNo`, but no `xRec`; locals of other functions never | |
| F-CMP-2 | the 5,000th object by name when only 300 are sent | the wanted one was cut off before filtering |
| F-SIG-2 | a text without placeholders shows no value parameter | shows that the argument is one too many |
| F-INL-3 | ` ,Draft,Final` gives `Final` = 2 | |
| F-INL-1 | each line of a 20-line `Permissions` list; only the visible range is computed | |
| F-EDT-1 | a function with attributes folds from `PROCEDURE` | the folded line shows `[Test]` and hides the name |
| F-WSP-5 | 2,000 files change at once; one changes; one is deleted and restored | one rebuild, one file read, warning gone |
| F-LNS-1 | the number in the lens equals the length of the list behind it | nobody trusts it again |
| Q-PER-4 | a request while the index is cold: colours at once, navigation waits briefly | the editor feels dead |
| Q-COR-3 | half a file, every fifth line missing, rubbish lines in between | |
