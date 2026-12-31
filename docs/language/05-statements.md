# 05 Statements

*Came here from a message in VS Code? [Which errors there are, and how to switch one off](../features.md#errors).*

Sources: [Control statements](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/c-al-control-statements), [Conditional](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/c-al-conditional-statements), [Repetitive](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/c-al-repetitive-statements), [WITH](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/c-al-with-statements), [BREAK](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/c-al-break-statement), [ASSERTERROR](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/c-al-asserterror-statements).

```ebnf
Block       = "BEGIN" Statements "END" ;
Statements  = [ Statement ] { ";" [ Statement ] } ;
Statement   = Block | If | Case | For | ForEach | While | Repeat | With
            | AssertError | Exit | Break | Assignment | Call ;
If          = "IF" Expression "THEN" [ Statement ] [ "ELSE" [ Statement ] ] ;
Case        = "CASE" Expression "OF" [ CaseLine ] { ";" [ CaseLine ] } [ "ELSE" Statements ] "END" ;
CaseLine    = Element { "," Element } ":" [ Statement ] ;
For         = "FOR" Postfix ":=" Expression ( "TO" | "DOWNTO" ) Expression "DO" [ Statement ] ;
ForEach     = "FOREACH" Name "IN" Expression "DO" [ Statement ] ;
While       = "WHILE" Expression "DO" [ Statement ] ;
Repeat      = "REPEAT" Statements "UNTIL" Expression ;
With        = "WITH" Postfix "DO" [ Statement ] ;
AssertError = "ASSERTERROR" Statement ;
Exit        = "EXIT" [ "(" Expression ")" ] ;
Break       = "BREAK" ;
Assignment  = Postfix ( ":=" | "+=" | "-=" | "*=" | "/=" ) Expression ;
Call        = Postfix ;
```

## Structure

- **STM-001** `[MS]` `;` **separates** statements. Extra ones create empty statements, so `BEGIN ; END` is valid.
- **STM-002** `[MS]` `;` before `ELSE` is an error in an `IF`. It is the most common C/AL syntax mistake: report it at the `;` and continue as if it were absent.
- **STM-003** `[MS]` `ELSE` belongs to the nearest `IF` without one.
- **STM-004** `[CORPUS]` `IF x THEN;` is a deliberate idiom: use the result, do nothing (`IF Rec.FIND THEN;`).

## CASE

- **STM-010** `[MS]` The first matching line runs; there is no fall-through. Value sets are expressions or ranges: `1,2,10..20:`.
- **STM-011** `[MS]` The `ELSE` of a `CASE` takes a statement *list* up to `END`, and is preceded by the `;` of the last line. The parser must not give it to an inner `IF`.
- **STM-012** `[CORPUS]` `CASE TRUE OF` with Boolean value sets is a common idiom.
- **STM-013** `[MS]` The selector cannot be a record. Value sets are converted to the selector's type, except when the selector is `Code`; then a lower-case literal never matches.

## Loops

- **STM-020** `[MS]` `FOR` bounds are converted to the control variable's type. Changing the control variable inside the loop is unpredictable, and it is undefined after the loop.
- **STM-021** `[MS]` `FOREACH` iterates .NET collections only.
- **STM-022** `[MS]` `REPEAT … UNTIL` runs at least once and needs no `BEGIN`.
- **STM-023** `[MS]` The standard record loop is `IF Rec.FINDSET THEN REPEAT … UNTIL Rec.NEXT = 0;`.

## WITH

- **STM-030** `[MS]` `WITH Rec DO` lets members of `Rec` be used without a qualifier. Inner `WITH` wins over outer. `[CORPUS]` The operand need not be a record, although the help says so: compiled code has `WITH XMLDOMMgt DO` on a codeunit variable. It is not rare: the CRONUS code has 4,110 `WITH` statements. This changes name binding: see [chapter 09](09-name-resolution.md).

## Leaving

- **STM-040** `[MS]` `BREAK` leaves the innermost loop. `CurrReport.BREAK` and `currXMLport.BREAK` are functions that also end the trigger.
- **STM-041** `[MS]` `EXIT` ends the function or trigger, `EXIT(value)` returns a value. `EXIT(value)` is a compile error where no return value is declared ([EXIT](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/c-al-repetitive-statements)). The help says so of local functions and of all triggers; `[PRODUCT]` a trigger that returns something may use it. In CRONUS it stands 16,128 times where something is returned, and never in the 47,401 functions and triggers that return nothing. Not settled: `EXIT(value)` in a `TryFunction`, in `OnRun` and in events of .NET and add-ins; nobody uses it there.
- **STM-042** `[MS]` Without `EXIT(value)` a function returns the default of its return type (`0`, `''`, `FALSE`).
- **STM-043** `[MS]` `ERROR` ends execution and rolls back. For control-flow analysis these end a path: `EXIT`, `ERROR`, `CurrReport.QUIT/SKIP/BREAK`, `currXMLport.QUIT/SKIP/BREAK`, `BREAK`. `FIELDERROR` also raises an error. The help: `BREAK` [ends the trigger](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/break-function--report--xmlport-), `QUIT` [leaves the report](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/quit-function--report--xmlport-), `SKIP` [goes on with the next record](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/skip-function--report--xmlport-). `[PRODUCT]` In a function that a trigger calls, they end that function too: NAV compiles `EXIT` to a `return`, but none of the 1,805 calls of `SKIP`, `BREAK` and `QUIT` in CRONUS has one behind it, so what the help says of a trigger must be done by the call itself. That is a conclusion, firm for `BREAK` and `QUIT`; for `SKIP` the help does not say that the trigger ends at once. `ERROR` [ends the execution](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/error-function--dialog-).

## ASSERTERROR

- **STM-050** `[MS]` `ASSERTERROR statement` succeeds only if the statement fails. It is meant for test codeunits. Code after it is reachable, even after `ASSERTERROR ERROR(…)`.
