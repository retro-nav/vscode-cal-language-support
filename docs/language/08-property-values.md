# 08 Property values

Property values contain several small languages. Choosing the wrong one gives false names, wrong colours and missed references.

## Kinds

**PRP-001**

| Kind | Examples | Treatment |
| --- | --- | --- |
| Text, multi-language | `CaptionML` `ToolTipML` `OptionCaptionML` `InstructionalTextML` `ReqFilterHeadingML` `PageNamesML` | `LANG=text` list; never code |
| Text | `Description` `ObsoleteReason` `Version List` | never code |
| Option list | `OptionString` | comma-separated members, blanks significant |
| Enumeration | `PageType` `FieldClass` `Importance` | values in [`properties.json`](../../catalog/properties.json) |
| Yes/No | `AutoIncrement` `Editable` | `Yes` `No`; some also take an expression |
| Expression | `SourceExpr` `StyleExpr` `CaptionClass` `AutoFormatExpr` `DataCaptionExpr` `TableIDExpr` `IndentationColumnName`, dynamic `Visible` `Enabled` `Editable` | [chapter 04](04-expressions.md) |
| Object reference | `SourceTable=Table18` `DataItemTable=Table18` `PagePartID=Page21` `RunObject=Page 21` `TableNo=18` `CardPageID` `LookupPageID` | three spellings of an id: joined, spaced, bare; sometimes a name (from practice) |
| Field list | `SumIndexFields` `ReqFilterFields` `DataCaptionFields` `ODataKeyFields`, `KEYS` and `FIELDGROUPS` columns | unquoted names separated by `,` |
| Formula | `CalcFormula` `TableRelation` | below |
| View | `SourceTableView` `DataItemTableView` `RunPageView` `SubPageView` | below |
| Link | `DataItemLink` `SubPageLink` `RunPageLink` `LinkFields` | below |
| Code | every `On…` trigger | [chapter 05](05-statements.md) |

## Names in property values

- **PRP-002** `[CORPUS]` Unlike code, names here are often **unquoted with spaces**: `WHERE (Table Name=CONST(Customer),No.=FIELD(No.))`. A name ends at `=`, `,`, `(`, `)`, `.` before a name, or `::`, not at a space. Names may contain `.`, `-`, `/`, `%`, `&`, `+` and parentheses (`Balance (LCY)`, `Tolerance (+)`).
- **PRP-003** `[CORPUS]` Table names in formulas are quoted when needed; field names inside `WHERE` are not. `Field.No.` is table `Field`, field `No.`: dots alone need no quotes. Behind the table a field with a blank is quoted as well: `"User Setup"."User ID"`.
- **PRP-004** `[CORPUS]` Some exports name tables and fields by number: `Table18`, `Field1`. `[PRODUCT]` The CRONUS database stores them this way: `LinkFields=Field34=FIELD(Field34)`. Resolve a number to the name before comparing.
- **PRP-006** Parentheses in a name need not balance. NAV cuts names at 30 characters wherever that falls, leaving `Default Shipping Address (Exte`. Counting brackets across a name swallows the entries after it.
- **PRP-007** `[PRODUCT]` Names and texts contain keywords: field `End Date`, option members `Title Case` and `Begin-Total`. Outside a trigger body no keyword opens or closes anything. Inside one, keywords in comments do not count either: a commented-out `// CASE` has no `END`.
- **PRP-008** `[CORPUS]` A dot separates table from field, or belongs to the name:

| Written | Read as |
| --- | --- |
| `"Item Vendor"."Vendor Item No."` | table, field |
| `Bin.Code` | table, field |
| `Store.No.` | table `Store`, field `No.` |
| `"Fixed Asset".No.2` | table, field `No.2` (from practice) |
| `Lot No. Filter=FIELD(Lot No.)` | one field on each side: no table is named inside `WHERE` |

- **PRP-005** `[PRODUCT]` Pages may be named instead of numbered: `CardPageID=Finance Charge Terms Card`, next to `LookupPageID=Page5`.

## Formulas

**PRP-010** `[MS]` ([CalcFormula](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/calculation-formulas-and-the-calcformula-property))

```ebnf
CalcFormula   = [ "-" ] ( "Exist" | "Sum" | "Average" ) "(" Source ")"
              | ( "Count" | "Min" | "Max" | "Lookup" ) "(" Source ")" ;
Source        = Table [ "." Field ] [ "WHERE" "(" Filters ")" ] ;
Filters       = Filter { "," Filter } ;
Filter        = Field "=" ( "CONST" "(" Constant ")" | "FILTER" "(" FilterText ")"
              | "FIELD" "(" FieldRef ")" ) ;
FieldRef      = Field | "UPPERLIMIT" "(" FieldRef ")" | "FILTER" "(" Field ")" ;
```

**PRP-011** `[MS]` ([TableRelation](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/setting-relationships-between-tables))

```ebnf
TableRelation = Target | "IF" "(" Filters ")" Target [ "ELSE" TableRelation ] ;
Target        = Table [ "." Field ] [ "WHERE" "(" Filters ")" ] ;
```

- **PRP-012** `[MS]` `Exist` and `Count` take a table only; the others need a field.
- **PRP-013** Left of `=` in `WHERE`: a field of the **target** table. Inside `FIELD(…)`: a field of the table that **owns** the property. In an `IF` condition: fields of the owner.
- **PRP-014** `[CORPUS]` The help omits `FIELD(…)` from the `TableRelation` grammar, but compiled objects use it: `WHERE (TableNo=FIELD(Table ID))`.
- **PRP-015** `[MS]` Without a field, a relation targets the primary key field of the related table.
- **PRP-017** `[PRODUCT]` `Date=FIELD(UPPERLIMIT(Date Filter))` takes only the upper end of the filter: everything **up to** it, and not that one day. The database marks such filters `OnlyMaxLimit`, and they are the difference between `Balance at Date` and `Net Change` of table 15, which have the same formula otherwise.
- **PRP-016** `[MS]` A `CalcFormula` result type is limited: `Exist` → `Boolean`, `Count` → `Integer`, `Sum` and `Average` → numeric.

## Views

**PRP-020** `[CORPUS]`

```ebnf
View = [ "SORTING" "(" Field { "," Field } ")" ] [ "ORDER" "(" ( "Ascending" | "Descending" ) ")" ]
       [ "WHERE" "(" Filters ")" ] ;
```

Fields belong to the table the view applies to: the page's or data item's own table, but for `RunPageView` and `SubPageView` the **target page's** source table.

- **PRP-021** `DataItemTableFilter` (queries) and `ColumnFilter` are the same filter list without the `WHERE ( … )` around it. `[PRODUCT]` The first names fields of the data item's table, the second the **column** it stands on: CRONUS stores the number of the column.

## Links

**PRP-030** `Field "=" ( "FIELD" "(" Field ")" | "CONST" "(" … ")" | "FILTER" "(" … ")" )`, comma-separated. Queries use `Field=DataItem.Field` `[MS]`.

| Property | Left side | Inside `FIELD()` |
| --- | --- | --- |
| `DataItemLink` (report) `[PRODUCT]` | this data item | the data item named by `DataItemLinkReference`; without it, the last one before with a lower indentation `[MS]` |
| `DataItemLink` (query) `[MS]` | this data item | `DataItem.Field` of an upper item |
| `LinkFields` (XMLport) `[CORPUS]` | this element's table | the element named by `LinkTable` |
| `SubPageLink` `[PRODUCT]` | the **sub-page's** table | the enclosing page's table, or that of the part named by `ProviderID` (PRP-034) |
| `RunPageLink` `[PRODUCT]` | the **target page's** table | the current page's table |

The last two read the opposite way from the first. Getting this backwards resolves names to the wrong table. CRONUS proves both sides: read this way, the two fields have the same type in all but one of some 4,000 links.

- **PRP-031** `[PRODUCT]` A link in a query can name any data item before it, not only the last: `Item No.=Item."No."`. `DataItemLinkReference` and `LinkTable` give the **variable name** of the data item or table element. Without one that is the name of the table (OBJ-030). The name of the element in the XML does not count: in 17 of the 38 `LinkTable` in CRONUS no element is called so.
- **PRP-034** `[PRODUCT]` A part with `ProviderID` follows another part instead of the page. Its value is the number of that control, and what stands inside `FIELD()` in `SubPageLink` belongs to the table of **that** part's page. On page 42 the FactBox for the sales line follows control 58, the lines.
- **PRP-032** `PagePartID` does not change what `Rec` means on its own control: only the left side of `SubPageLink` belongs to the sub-page.
- **PRP-033** `[CORPUS]` `SourceField=Sales Header::Sell-to Customer No.`: the part before `::` and the part after it are single names, spaces included. The left side is the element's variable name or the table's name.

## Filter strings

**PRP-040** `[MS]` ([filter syntax](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/entering-criteria-in-filters)) Used in `FILTER(…)`, `SETFILTER` and `SETVIEW`: `..` `|` `&` `<>` `>` `>=` `<` `<=` `*` `?` `@` `( )` and `''` to quote. In `SETFILTER`, `%1` inserts a value. `[OPEN]` Which signs of that value stay signs of a filter is not known ([OQ-19](open-questions.md)).

## Others

- **PRP-050** `[CORPUS]` `Permissions=TableData 17=rimd,TableData 21=r`: read, insert, modify, delete. From practice: `AccessByPermission` has the same form with one object, and can also ask for execute `[MS]` ([AccessByPermission](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/accessbypermission-property)).
- **PRP-051** `[MS]` `DecimalPlaces=2:5` is minimum and maximum; either may be missing.
- **PRP-056** `[PRODUCT]` `IndentationColumnName` is an expression, although its name says column: the metadata of CRONUS has the number of a field there, or a compiled expression of its own.
- **PRP-052** `[MS]` `CaptionClass` is an expression producing `'area,…'`, resolved by application code, so its caption cannot be known statically.
- **PRP-053** `[CORPUS]` `OptionString` and `OptionCaptionML` pair by position. Their counts should match.
- **PRP-054** `[PRODUCT]` Empty members count: in `[ ,Invoice,,Credit Memo]` the ordinals are 0 to 3, and member 2 has no name. `[CORPUS]` A list that starts with a blank is bracketed; the brackets are not part of the first member.
- **PRP-055** `[PRODUCT]` `FILTER(<>Credit Memo&<>Return Order)` holds two conditions, split at `&`, although `&` can also be part of a name (`Mix & Match`). Between comparison operators it separates.
