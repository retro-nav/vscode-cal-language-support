# 04 Expressions

*Came here from a message in VS Code? [Which errors there are, and how to switch one off](../features.md#errors).*

## Precedence

**EXP-001** `[MS]` From tightest to loosest ([C/AL Operators](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/c-al-operators)):

| Level | Operators |
| --- | --- |
| 1 | `.` `[ ]` `( )` `::` |
| 2 | `NOT`, unary `-`, unary `+` |
| 3 | `*` `/` `DIV` `MOD` `AND` `XOR` |
| 4 | `+` `-` `OR` |
| 5 | `>` `<` `>=` `<=` `=` `<>` `IN` |
| 6 | `..` |

**This is Pascal's order, not C's.** `AND` binds like `*`, `OR` like `+`, and comparisons are looser than both:

| Written | Means | Consequence |
| --- | --- | --- |
| `A = 1 AND B = 2` | `A = (1 AND B) = 2` | type error; must be `(A = 1) AND (B = 2)` |
| `NOT A = B` | `(NOT A) = B` | usually not what was meant |
| `NOT X IN [1,2]` | `(NOT X) IN [1,2]` | needs `NOT (X IN [1,2])` |

`[PRODUCT]` The CRONUS code agrees. Of its 13,141 logical operators, only three stand beside a comparison without parentheses, and those are valid only in this order: `IF NOT ServHeader.READPERMISSION AND "Invoice after Service" = TRUE THEN` compares the whole conjunction with `TRUE`, and that is how NAV compiled it.

A parser with C-like precedence accepts these silently, builds the wrong tree and gives wrong types and hovers. **EXP-002** Binary operators of one level associate to the left.

## Grammar

```ebnf
Expression  = Sum { RelOp ( Sum | Set ) } ;
RelOp       = "=" | "<>" | "<" | "<=" | ">" | ">=" | "IN" ;
Sum         = Product { ( "+" | "-" | "OR" ) Product } ;
Product     = Unary { ( "*" | "/" | "DIV" | "MOD" | "AND" | "XOR" ) Unary } ;
Unary       = { "NOT" | "+" | "-" } Postfix ;
Postfix     = Primary { "." Name | "::" ( Name | Integer ) | "[" ExprList "]" | "(" [ ExprList ] ")" } ;
Primary     = Literal | Name | "(" Expression ")" ;
Set         = "[" [ Element { "," Element } ] "]" ;
Element     = Expression | [ Expression ] ".." [ Expression ] ;
ExprList    = Expression { "," Expression } ;
Name        = Identifier | QuotedIdentifier ;
```

- **EXP-010** `[MS]` `..` appears only in a set or a `CASE` value list. It is not a general operator.
- **EXP-011** `[PRODUCT]` Comparisons chain to the left: `IF CalcSumValue < 0 = Positive THEN` compiles and means `(CalcSumValue < 0) = Positive`. Each step needs comparable types.
- **EXP-012** `[OPEN]` [OQ-09](open-questions.md) Open-ended ranges (`[5..]`) are not used in the CRONUS code. Parse them; no diagnostic.

## Calls

- **EXP-020** `[MS]` A call without arguments may omit the parentheses: `Customer.FINDSET`, `Customer.FINDSET()`. So `X.Y` alone may be a field, a variable or a call; only binding tells.
- **EXP-021** `[MS]` Optional arguments are dropped from the right only. `F(,2)` is an error. ([Function Calls](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/c-al-function-calls))
- **EXP-022** `[MS]` A `VAR` parameter receives a reference to the variable that is passed, and can change it. From practice: So a literal, a call or a compound expression is rejected; the help does not say so (SEM-009). `[PRODUCT]` A record field is allowed and written back; CRONUS does it 2,730 times.
- **EXP-023** `[MS]` Many built-ins return a `Boolean` whose *use changes behaviour*: `Rec.GET(x);` stops with an error when nothing is found, `IF Rec.GET(x) THEN` does not. In the catalog these have `returns.optional`. Hover must say so.
- **EXP-024** `[MS]` The same holds for functions marked `TryFunction`: errors are caught only when the result is used.
- **EXP-025** `[MS]` Some built-ins read and write through one name: `x := Rec.FILTERGROUP` and `Rec.FILTERGROUP(2)`. The help also *assigns* to them: `MyNotification.MESSAGE := 'text'`. A platform function without arguments may therefore be an assignment target.
- **EXP-026** `[PRODUCT]` Assigning to a function that has one parameter calls it with that value: `SetHideWarrantyWarning := TRUE` in table 5902 is compiled like `SetHideWarrantyWarning(TRUE)`.

## Field arguments

- **EXP-030** `[MS]` Parameters of type `Field` (`SETRANGE`, `CALCFIELDS`, `TESTFIELD`, `VALIDATE`, `FIELDNO` …) take a **field name resolved in the receiver**, not a value: in `Cust.SETRANGE("No.",Code)` the first argument belongs to `Cust`, and the second to the surrounding scope. `[PRODUCT]` So the same word can mean two things in one call: `Workflow.SETRANGE(Template,Template)` filters the field by the parameter. ([`functions.json`](../../catalog/functions.json) marks these `type: "Field"`.)
- **EXP-032** `[PRODUCT]` The second field of `COPYFILTER` is not looked up in the receiver. `Customer.COPYFILTER("Currency Filter","Currency Code")` copies the filter to `Currency Code` of the record that the surrounding code works on (a `WITH`, `Rec` or the data item); another record is named: `COPYFILTER("Date Filter",Vendor."Date Filter")`. The compiled code passes that record beside the field number.
- **EXP-033** `[PRODUCT]` The columns of a query are taken in the same way: in `WorkflowDefinition.SETRANGE(Code,Code)` the first `Code` is a column of the query, even in a table that has a field `Code`. The same goes for `SETFILTER`. `[MS]` `GETFILTER`, `COLUMNNO`, `COLUMNNAME` and `COLUMNCAPTION` take a column too; CRONUS does not use them. The catalog calls this parameter `Column`.
- **EXP-034** `[OPEN]` [OQ-21](open-questions.md) `PAGE.RUN(0,Entry,Quantity)` and `PAGE.RUNMODAL` take a field of the record as their third argument. In the calls we know, a name on its own is a field both of that record and of the surrounding one. Where the two differ, the name is unknown.
- **EXP-031** `[CORPUS]` The option qualifier in a *value* argument is resolved outside: `SETRANGE(Type,SalesLine.Type::Item)`.

## Option access

- **EXP-040** `[MS]` `X::Value`, where `X` is an option field or variable: `"Document Type"::Order`, `SalesHeader.Status::Open`. Its type is the option; its value is the ordinal.
- **EXP-041** `[MS]` Object ids by name: `DATABASE::Customer`, `CODEUNIT::"Sales-Post"`, `PAGE::"Customer Card"`, `REPORT::…`, `XMLPORT::…`, `QUERY::…`. The type is `Integer`. These are references to objects and must be found by *Find References*.
- **EXP-042** `[CORPUS]` Platform options: `TEXTENCODING::UTF8`, `ACTION::LookupOK`, `CLIENTTYPE::Windows` ([`option-types.json`](../../catalog/option-types.json)).
- **EXP-043** `[CORPUS]` Blank option members are written `Type::" "`.
- **EXP-044** `[OPEN]` [OQ-10](open-questions.md) Option members written as numbers (`Status::2`). None occur in the CRONUS code.

## Evaluation

- **EXP-050** `[PRODUCT]` **`AND` and `OR` always evaluate both sides.** The compiler never emits a short-circuit operator for them. So `IF Cust.GET(No) AND (Cust.Balance > 0)` reads `Balance` even when nothing was found, and a slow or failing function on the right always runs. That is why experienced developers nest `IF`s. Never suggest merging nested `IF`s into one `AND`.
- **EXP-051** `[PRODUCT]` The values of `IN […]` and of a `CASE` line are tested in order and stop at the first match.
