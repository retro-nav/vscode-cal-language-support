# Why C/AL is different

The decisions behind this specification, and the reason for each. If a rule looks odd, the answer is probably here. Every row marked ● has been checked against CRONUS or the C# compiled from it ([how](README.md#cronus-decides)).

C/AL comes from Pascal, lives in a database, and was edited for thirty years in a tool that was not a text editor. Most surprises follow from one of these four facts.

## 1. The source is a database, the text is an export

Developers never typed the file. C/SIDE stored numbers and showed names, and wrote text only on request.

| So | We must | Otherwise |
| --- | --- | --- |
| objects are written as numbers: `Record 18` ● | show the name beside the number, everywhere | nobody can read an export. This is the most useful single feature |
| the same object is a *number* in declarations and a *name* in code ● | index both, and treat them as one | half of all references are missing |
| each declaration has a hidden number, `@1000` | keep it through every edit, and pick a free one for new names | import fails, or a change looks like delete and add |
| layout, encoding and order are machine-made | edit only the characters that change | import breaks accents, and version control shows noise |
| comments outside bodies are not stored | never write one there | it disappears on import |
| names were typed into dialogs, so they contain spaces, dots, `%`, `/`, `(` and end after 30 characters | never use spaces or brackets to find where a name ends | whole parts of a table vanish |
| an export is often partial | treat *missing* as *unknown* | thousands of false errors |

## 2. Several languages in one file

A property is not code, but it can contain a formula, a filter, a link, a list, a text in five languages, or a whole function.

| So | We must | Otherwise |
| --- | --- | --- |
| `{` is structure in one place and a comment in another ● | know the section before reading a character | everything after the first brace is wrong |
| property values have about ten small grammars | choose the reader by property name | `End Date` becomes a keyword; `Amount (LCY)` a call |
| links read in different directions: `SubPageLink` names the other page first, `DataItemLink` its own table first | follow the property, not the look | the right field name in the wrong table, which nobody notices |
| reports contain XML and Visual Basic that use the column names | follow names into the layout | a rename breaks the printed report |

## 3. Pascal rules, with everything implicit

| So | We must | Otherwise |
| --- | --- | --- |
| `AND` binds like `*`, before `=` ● | use this order, not the one from C, Java or AL | wrong types and wrong advice |
| `AND` and `OR` always evaluate both sides ● | never suggest joining nested `IF`s | the "simpler" code reads records that were not found |
| most names have no owner: `Name`, `INSERT`, `SETRANGE(…)`. It depends on `WITH`, on the table, page or data item around it ● | resolve through scopes, and *tell the user which one it was* | references go to the wrong table |
| `WITH` is everywhere: 4,110 times in CRONUS ● | support it fully. Calling it bad style does not remove it | as above |
| `Rec` exists in tables, pages, and only in `OnRun` of a codeunit ● | offer it exactly there | code that does not compile |
| `Rec.SETRANGE(Name,Name)`: first a field of `Rec`, then your variable ● | know which arguments are fields | the two are mixed up |
| calls need no brackets, and some functions can be assigned to ● | decide *field, variable or function* only after resolving | wrong colours, missed calls |
| type words are ordinary names: `Date@1 : Date` ● | decide by position | the statement is lost |
| whether a result is *used* changes what happens: `Cust.GET(1);` stops with an error, `IF Cust.GET(1) THEN` does not ● | explain it in the hover | "unused result" is reported 6,728 times in correct code |
| a user's function hides a platform function of the same name ● | look for the user's first | jumps and hints go to the wrong function |

## 4. Behaviour lives in data

| So | We must | Otherwise |
| --- | --- | --- |
| options are stored as numbers, and lists often begin with a blank | show the number, counting the blank | wrong filters and wrong data in integrations |
| FlowFields are calculated only when asked | show the formula, and that it must be calculated | values that are always 0 |
| triggers run also on temporary records ● | never advise removing `TRUE` | values set by the trigger are missing, without any message |
| events connect code through a line of text above a function | make this link visible from both ends | code looks unused and is deleted |
| fields are copied by number (`TRANSFERFIELDS`) | compare by number, show names | data lands in the wrong field |
| 104 system tables exist in no export ● | ship their fields | "table not found" for `Integer`, `User`, `Field` |

## What this means for the design

1. **No regular expressions as a foundation.** Every answer above needs the place where a word stands.
2. **One resolver, used by everything.** Hover, references, rename and checks must not have their own idea of what a name is.
3. **"I do not know" is an answer.** Partial exports, .NET types and dynamic names make it common. It is shown, and never becomes a warning.
4. **The tree keeps everything**, spaces included, because the file must go back into NAV.
5. **CRONUS is the test**, not our opinion of good style: if Microsoft's working code triggers a check often, the check is wrong or is a matter of taste.
