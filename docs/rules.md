# Code rules

<!-- Written by tools/build/rule-page.ts. Change that or the table of rules, and run `generate`. -->

They judge code that compiles. None of them counts before the project has a file `cal-rules.yaml`; with one, every rule is on unless the file says otherwise. *CRONUS* is Microsoft's own application, 55,587 functions: a rule that finds much there is a matter of style ([all numbers](language/10-compile-time-rules.md#how-often-microsoft-does-it)).

## Change a rule

| To | Do |
| --- | --- |
| switch a rule off, or change how serious it is, for the whole project | choose *Change the rule* from the light bulb on a finding (`Ctrl+.`), or run **C/AL: Project Settings…**. Both write into `cal-rules.yaml`: [all it can say](../README.md#what-cal-rulesyaml-can-say) |
| allow one place | between `BEGIN` and `END`, write `// cal-ignore-rule commit-in-loop: why` above the line, with the name of the rule. [What to do elsewhere](features.md#allow-one-exception) |
| accept everything that is found today | [create a baseline](cal-check.md#the-baseline) |

## All rules

- [ms:design](#msdesign): [`field-not-calculated`](#field-not-calculated), [`text-too-long`](#text-too-long), [`placeholder-without-value`](#placeholder-without-value), [`findfirst-before-loop`](#findfirst-before-loop), [`findset-without-loop`](#findset-without-loop), [`needless-strsubstno`](#needless-strsubstno), [`assigned-not-used`](#assigned-not-used), [`name-hides-another`](#name-hides-another), [`asserterror-outside-tests`](#asserterror-outside-tests)
- [ms:localizability](#mslocalizability): [`formula-in-one-language`](#formula-in-one-language), [`option-captions-differ`](#option-captions-differ), [`untranslated-name`](#untranslated-name), [`text-not-translatable`](#text-not-translatable)
- [ms:readability](#msreadability): [`nested-with`](#nested-with), [`compared-with-true`](#compared-with-true), [`temporary-without-temp`](#temporary-without-temp), [`needless-begin`](#needless-begin)
- [alcops:platform](#alcopsplatform): [`write-in-try-function`](#write-in-try-function), [`temporary-record-for-page`](#temporary-record-for-page), [`fields-do-not-fit`](#fields-do-not-fit), [`too-many-key-values`](#too-many-key-values), [`filter-as-value`](#filter-as-value), [`calculated-in-loop`](#calculated-in-loop), [`value-as-filter`](#value-as-filter)
- [alcops:linter](#alcopslinter): [`missing-translation`](#missing-translation), [`count-compared-with-zero`](#count-compared-with-zero), [`object-by-number`](#object-by-number), [`complex-function`](#complex-function)
- [cal:transactions](#caltransactions): [`page-in-transaction`](#page-in-transaction), [`run-result-in-transaction`](#run-result-in-transaction), [`question-in-transaction`](#question-in-transaction), [`locked-after-reading`](#locked-after-reading), [`commit-in-loop`](#commit-in-loop), [`key-changed-in-loop`](#key-changed-in-loop)
- [cal:translations](#caltranslations): [`placeholders-differ`](#placeholders-differ)
- [cal:unused](#calunused): [`unused-object`](#unused-object), [`unused-field`](#unused-field), [`unused-function`](#unused-function), [`useless-silencing`](#useless-silencing)

## ms:design

After CodeCop, the rules of Microsoft for AL, and its guidelines for C/AL: design.

### field-not-calculated

Finds CALCFIELDS or SETAUTOCALCFIELDS on a field that is neither a FlowField nor a BLOB.

**warning** · [SEM-051](language/10-compile-time-rules.md) · after [AA0211](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/developer/analyzers/codecop-aa0211) · found in Microsoft's own code (CRONUS): 0 of 1,965 calls

The statement stops with an error as soon as it runs.

```cal
Customer.CALCFIELDS(Name);
```

Better:

```cal
Customer.CALCFIELDS(Balance);
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

### text-too-long

Finds texts that may be longer than the variable or field they are assigned to.

**warning** · [SEM-062](language/10-compile-time-rules.md) · after [AA0139](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/developer/analyzers/codecop-aa0139) · found in Microsoft's own code (CRONUS): 50

NAV does not cut a text that is too long. It works with the data of the test, and stops with an error at the first customer with a long name.

```cal
ShortName := Customer.Name;
```

Better:

```cal
ShortName := COPYSTR(Customer.Name,1,MAXSTRLEN(ShortName));
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

### placeholder-without-value

Finds texts with a placeholder, such as %2, that gets no value.

**warning** · [SEM-057](language/10-compile-time-rules.md) · after [AA0131](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/developer/analyzers/codecop-aa0131) · found in Microsoft's own code (CRONUS): 25 of 11,525

The user reads `%1` instead of a name.

```cal
MESSAGE(LateMsg);
```

Better:

```cal
MESSAGE(LateMsg,Customer.Name);
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

### findfirst-before-loop

Finds FINDFIRST before a loop, where FINDSET belongs.

**hint** · [SEM-082](language/10-compile-time-rules.md) · after [AA0233](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/developer/analyzers/codecop-aa0233) · found in Microsoft's own code (CRONUS): 61 of 3,173

`FINDFIRST` reads one record, and the loop has to ask again for the others.

```cal
IF Customer.FINDFIRST THEN
  REPEAT
    Total += 1;
  UNTIL Customer.NEXT = 0;
```

Better:

```cal
IF Customer.FINDSET THEN
  REPEAT
    Total += 1;
  UNTIL Customer.NEXT = 0;
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

### findset-without-loop

Finds FINDSET without a loop behind it.

**hint** · [SEM-082](language/10-compile-time-rules.md) · after [AA0181](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/developer/analyzers/codecop-aa0181) · found in Microsoft's own code (CRONUS): 0 of 2,752

`FINDSET` prepares many records, and only one is used.

```cal
PROCEDURE Show@1();
VAR
  OneCustomer@1000 : Record 50000;
BEGIN
  IF OneCustomer.FINDSET THEN
    MESSAGE(OneCustomer.Name);
END;
```

Better:

```cal
PROCEDURE Show@1();
VAR
  OneCustomer@1000 : Record 50000;
BEGIN
  IF OneCustomer.FINDFIRST THEN
    MESSAGE(OneCustomer.Name);
END;
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

### needless-strsubstno

Finds STRSUBSTNO in MESSAGE, ERROR or CONFIRM, which fill in values themselves.

**hint** · [SEM-116](language/10-compile-time-rules.md) · after [AA0231](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/developer/analyzers/codecop-aa0231) · found in Microsoft's own code (CRONUS): 325 of 7,555

It is one call more to read.

```cal
MESSAGE(STRSUBSTNO(LateMsg,Customer.Name));
```

Better:

```cal
MESSAGE(LateMsg,Customer.Name);
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

### assigned-not-used

Finds local variables that get values, and that nothing reads.

**hint** · [SEM-117](language/10-compile-time-rules.md) · after [AA0206](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/developer/analyzers/codecop-aa0206) · found in Microsoft's own code (CRONUS): 17

Either it is left over, or somebody forgot to use it.

```cal
PROCEDURE Show@1();
VAR
  OldName@1000 : Text[50];
BEGIN
  OldName := Customer.Name;
  MESSAGE(Customer.Name);
END;
```

Better:

```cal
PROCEDURE Show@1();
BEGIN
  MESSAGE(Customer.Name);
END;
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

### name-hides-another

Finds local variables and parameters with the name of a global variable or a field.

**hint** · [SEM-118](language/10-compile-time-rules.md) · after [AA0198](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/developer/analyzers/codecop-aa0198) · found in Microsoft's own code (CRONUS): 2,613 of 213,677 local variables and parameters

Whoever reads the function believes that it changes the global variable.

```cal
PROCEDURE Add@1(Total@1000 : Integer) : Integer;
BEGIN
  EXIT(Total + 1);
END;
```

Better:

```cal
PROCEDURE Add@1(OldTotal@1000 : Integer) : Integer;
BEGIN
  EXIT(OldTotal + 1);
END;
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

### asserterror-outside-tests

Finds ASSERTERROR in code that is no test.

**hint** · [SEM-115](language/10-compile-time-rules.md) · after [AA0161](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/developer/analyzers/codecop-aa0161) · not in test code · found in Microsoft's own code (CRONUS): 0

It is made for tests that expect an error. Ordinary code asks for the result, or uses a try function.

```cal
ASSERTERROR Customer.INSERT;
```

Better:

```cal
IF NOT Customer.INSERT THEN
  MESSAGE(LateMsg,Customer.Name);
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

## ms:localizability

After CodeCop and the guidelines: texts for users in several languages.

### formula-in-one-language

Finds date formulas without <…>, which are read in the language of the user.

**warning** · [SEM-056](language/10-compile-time-rules.md) · after [AA0462](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/developer/analyzers/codecop-aa0462) · found in Microsoft's own code (CRONUS): 0 of 639

A German user writes *30T* for thirty days, so for them `30D` is no date formula.

```cal
DueDate := CALCDATE('30D',TODAY);
```

Better:

```cal
DueDate := CALCDATE('<30D>',TODAY);
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

### option-captions-differ

Finds more or fewer option captions than options.

**warning** · [SEM-058](language/10-compile-time-rules.md) · after [AA0224](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/developer/analyzers/codecop-aa0224) · found in Microsoft's own code (CRONUS): 2 of 1,921

Every caption behind the missing one stands at the wrong option.

```cal
{ 10  ;   ;Status              ;Option        ;OptionCaptionML=ENU=Open,Closed;
                                               OptionString=Open,Released,Closed }
```

Better:

```cal
{ 10  ;   ;Status              ;Option        ;OptionCaptionML=ENU=Open,Released,Closed;
                                               OptionString=Open,Released,Closed }
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

### untranslated-name

Finds names that are never translated, as from FIELDNAME, in texts for users.

**warning** · [SEM-072](language/10-compile-time-rules.md) · after [AA0448](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/developer/analyzers/codecop-aa0448) · not in test code · found in Microsoft's own code (CRONUS): 9

Names of fields and tables are for developers. Captions are translated.

```cal
MESSAGE(LateMsg,Customer.FIELDNAME(Name));
```

Better:

```cal
MESSAGE(LateMsg,Customer.FIELDCAPTION(Name));
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

### text-not-translatable

Finds words written directly in MESSAGE, ERROR or CONFIRM instead of in a text constant.

**warning** · [SEM-079](language/10-compile-time-rules.md) · after [AA0216](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/developer/analyzers/codecop-aa0216) · not in test code · found in Microsoft's own code (CRONUS): 0 of 7,555

Only text constants have several languages.

```cal
MESSAGE('%1 is late.',Customer.Name);
```

Better:

```cal
MESSAGE(LateMsg,Customer.Name);
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

## ms:readability

After CodeCop and the guidelines: code that is easy to read.

### nested-with

Finds WITH inside of another WITH.

**hint** · [SEM-111](language/10-compile-time-rules.md) · after [AA0040](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/developer/analyzers/codecop-aa0040) · found in Microsoft's own code (CRONUS): 4 of 4,110

Both records may have a field `Name`. The inner one wins, and a new field can change that without a word.

```cal
WITH Customer DO
  WITH Vendor DO
    MESSAGE(Name);
```

Better:

```cal
WITH Vendor DO
  MESSAGE(Name);
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

### compared-with-true

Finds Boolean values compared with TRUE or FALSE.

**hint** · [SEM-112](language/10-compile-time-rules.md) · found in Microsoft's own code (CRONUS): 70

`Blocked` and `NOT Blocked` are shorter and say the same.

```cal
IF Customer.Blocked = TRUE THEN
  EXIT;
```

Better:

```cal
IF Customer.Blocked THEN
  EXIT;
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

### temporary-without-temp

Finds temporary records without Temp in their name.

**hint** · [SEM-119](language/10-compile-time-rules.md) · after [AA0073](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/developer/analyzers/codecop-aa0073) · found in Microsoft's own code (CRONUS): 68 among local variables

Whoever reads `OldCustomer.DELETEALL` far from the declaration has to know that no customer is lost.

```cal
OldCustomer@1100 : TEMPORARY Record 50000;
```

Better:

```cal
TempOldCustomer@1100 : TEMPORARY Record 50000;
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

### needless-begin

Finds BEGIN and END around a single statement.

**hint** · [SEM-113](language/10-compile-time-rules.md) · after [AA0005](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/developer/analyzers/codecop-aa0005) · found in Microsoft's own code (CRONUS): 709

Two words and a line that say nothing.

```cal
IF Customer.Blocked THEN BEGIN
  EXIT;
END;
```

Better:

```cal
IF Customer.Blocked THEN
  EXIT;
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

## alcops:platform

After ALCops, a collection of the community for AL: what the platform does with the code.

### write-in-try-function

Finds INSERT, MODIFY, DELETE and the like in a try function.

**warning** · [SEM-075](language/10-compile-time-rules.md) · after [PC0040](https://alcops.dev/docs/analyzers/platformcop/pc0040/) · not in test code · found in Microsoft's own code (CRONUS): 0 in 138 functions

By default the server forbids it when the result of the function is used. Where `DisableWriteInsideTryFunctions` allows it, what was written stays, although the function failed.

```cal
[TryFunction]
PROCEDURE TryRegister@1();
BEGIN
  Customer.INSERT;
  Check(Customer);
END;
```

Better:

```cal
[TryFunction]
PROCEDURE TryRegister@1();
BEGIN
  Check(Customer);
END;
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

### temporary-record-for-page

Finds SETRECORD with a temporary record.

**hint** · [SEM-061](language/10-compile-time-rules.md) · after [PC0036](https://alcops.dev/docs/analyzers/platformcop/pc0036/) · found in Microsoft's own code (CRONUS): 6 of 152

The help says that the page cannot use such a record. Microsoft does it all the same, so this is a hint: see whether the page shows the right record.

```cal
CustomerCard.SETRECORD(TempCustomer);
```

Better:

```cal
CustomerCard.SETRECORD(Customer);
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

### fields-do-not-fit

Finds TRANSFERFIELDS between tables that have different types under one field number.

**warning** · [SEM-054](language/10-compile-time-rules.md) · after [PC0020](https://alcops.dev/docs/analyzers/platformcop/pc0020/) · found in Microsoft's own code (CRONUS): 0 of 555

Fields are paired by number, and only `Text` and `Code` are converted. It stops with an error as soon as it runs.

```cal
Vendor.TRANSFERFIELDS(Customer);
```

Better:

```cal
Vendor.Name := Customer.Name;
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

### too-many-key-values

Finds GET with more values than the primary key has fields.

**warning** · [SEM-053](language/10-compile-time-rules.md) · after [PC0013](https://alcops.dev/docs/analyzers/platformcop/pc0013/) · found in Microsoft's own code (CRONUS): 0 of 12,505

The statement stops with an error as soon as it runs. Fewer values are allowed.

```cal
Customer.GET('10000',1);
```

Better:

```cal
Customer.GET('10000');
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

### filter-as-value

Finds SETRANGE with a filter, which it takes as a value.

**warning** · [SEM-055](language/10-compile-time-rules.md) · after [PC0003](https://alcops.dev/docs/analyzers/platformcop/pc0003/) · found in Microsoft's own code (CRONUS): 0 of 24,563

It looks for a customer whose name really is `A*`, and finds none.

```cal
Customer.SETRANGE(Name,'A*');
```

Better:

```cal
Customer.SETFILTER(Name,'A*');
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

### calculated-in-loop

Finds CALCFIELDS in every round of a loop, where SETAUTOCALCFIELDS before it is faster.

**hint** · [SEM-081](language/10-compile-time-rules.md) · after [PC0035](https://alcops.dev/docs/analyzers/platformcop/pc0035/) · found in Microsoft's own code (CRONUS): 140 of 1,904

Every round asks the database once more. Before the loop, the sums are read together with the records.

```cal
IF Customer.FINDSET THEN
  REPEAT
    Customer.CALCFIELDS(Balance);
    Total += Customer.Balance;
  UNTIL Customer.NEXT = 0;
```

Better:

```cal
Customer.SETAUTOCALCFIELDS(Balance);
IF Customer.FINDSET THEN
  REPEAT
    Total += Customer.Balance;
  UNTIL Customer.NEXT = 0;
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

### value-as-filter

Finds SETFILTER with a field as the filter, whose value may hold signs such as & or *.

**hint** · [SEM-078](language/10-compile-time-rules.md) · after [PC0019](https://alcops.dev/docs/analyzers/platformcop/pc0019/) · found in Microsoft's own code (CRONUS): 147

A customer called *Smith & Sons* gives the filter `Smith` and `Sons`, which nobody passes.

```cal
Customer2.SETFILTER(Name,Customer.Name);
```

Better:

```cal
Customer2.SETRANGE(Name,Customer.Name);
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

## alcops:linter

After ALCops: speed, translations, and code that is hard to follow.

### missing-translation

Finds texts and captions that lack one of the "languages" of the project, but not controls and fields without any caption.

**warning** · [DCL-017](language/06-declarations.md) · after [LC0091](https://alcops.dev/docs/analyzers/lintercop/lc0091/) · not in test code · found in Microsoft's own code (CRONUS): not counted: it has one language

Users of that language read the text in another one. `cal-rules.yaml` says which languages a project has, here `languages: [ENU, DEU]`. Without that this rule finds nothing.

```cal
PaidMsg@1100 : TextConst 'ENU=Paid.';
```

Better:

```cal
PaidMsg@1100 : TextConst 'ENU=Paid.;DEU=Bezahlt.';
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

### count-compared-with-zero

Finds COUNT compared with 0, where ISEMPTY is faster.

**hint** · [SEM-080](language/10-compile-time-rules.md) · after [LC0081](https://alcops.dev/docs/analyzers/lintercop/lc0081/) · found in Microsoft's own code (CRONUS): 57 of 874

The database counts all records, although one would be enough to know.

```cal
IF Customer.COUNT = 0 THEN
  EXIT;
```

Better:

```cal
IF Customer.ISEMPTY THEN
  EXIT;
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

### object-by-number

Finds objects that are run by number, as in PAGE.RUN(21).

**hint** · [SEM-114](language/10-compile-time-rules.md) · after [LC0003](https://alcops.dev/docs/analyzers/lintercop/lc0003/) · found in Microsoft's own code (CRONUS): 0

Nobody knows all numbers by heart, and C/SIDE checks a name when it compiles.

```cal
PAGE.RUN(50000);
```

Better:

```cal
PAGE.RUN(PAGE::"Customer Card");
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

### complex-function

Finds functions and triggers with many conditions and loops in one another.

**hint** · [SEM-110](language/10-compile-time-rules.md) · after [LC0090](https://alcops.dev/docs/analyzers/lintercop/lc0090/) · limit 15 · found in Microsoft's own code (CRONUS): 1,610 of 55,587 functions

Mistakes hide where nobody can keep all conditions in mind. The limit is an option, and is 3 in this example instead of 15. [How it counts](../specs/007-rule-sets.md#how-hard-a-function-is-to-follow).

```cal
PROCEDURE Check@1();
BEGIN
  IF Customer.FIND THEN
    IF Customer.Blocked THEN
      IF Total > 0 THEN
        MESSAGE(LateMsg,Customer.Name);
END;
```

Better:

```cal
PROCEDURE Check@1();
BEGIN
  IF NOT Customer.FIND THEN
    EXIT;
  IF NOT Customer.Blocked THEN
    EXIT;
  IF Total > 0 THEN
    MESSAGE(LateMsg,Customer.Name);
END;
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

## cal:transactions

Our own: what is written, locked and undone together.

### page-in-transaction

Finds RUNMODAL of a page, or of a report with its request page, after a write without COMMIT.

**warning** · [SEM-074](language/10-compile-time-rules.md) · found in Microsoft's own code (CRONUS): 0 of 2,213

NAV refuses to wait for a user while records are locked, and the user sees that as an error.

```cal
Customer.INSERT;
PAGE.RUNMODAL(PAGE::"Customer Card",Customer);
```

Better:

```cal
Customer.INSERT;
COMMIT;
PAGE.RUNMODAL(PAGE::"Customer Card",Customer);
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

### run-result-in-transaction

Finds IF CODEUNIT.RUN after a write without COMMIT.

**warning** · [SEM-074](language/10-compile-time-rules.md) · found in Microsoft's own code (CRONUS): 0

Whoever asks for the result wants to go on after an error, and then NAV could not undo what was written before.

```cal
Customer.MODIFY;
IF NOT CODEUNIT.RUN(CODEUNIT::"Send Letter") THEN
  MESSAGE(LateMsg,Customer.Name);
```

Better:

```cal
Customer.MODIFY;
COMMIT;
IF NOT CODEUNIT.RUN(CODEUNIT::"Send Letter") THEN
  MESSAGE(LateMsg,Customer.Name);
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

### question-in-transaction

Finds CONFIRM or STRMENU after a write or LOCKTABLE without COMMIT.

**hint** · [SEM-076](language/10-compile-time-rules.md) · not in test code · found in Microsoft's own code (CRONUS): 4 of 1,110

What was written or locked stays locked until the user answers, and they may be at lunch.

```cal
Customer.LOCKTABLE;
IF CONFIRM(SureQst) THEN
  Customer.DELETEALL;
```

Better:

```cal
IF CONFIRM(SureQst) THEN BEGIN
  Customer.LOCKTABLE;
  Customer.DELETEALL;
END;
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

### locked-after-reading

Finds LOCKTABLE after the table was read.

**hint** · [SEM-066](language/10-compile-time-rules.md) · found in Microsoft's own code (CRONUS): 14 of 913

Somebody else may have changed the record between reading and locking, and their change is overwritten.

```cal
Customer.FINDLAST;
Customer.LOCKTABLE;
```

Better:

```cal
Customer.LOCKTABLE;
Customer.FINDLAST;
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

### commit-in-loop

Finds COMMIT in a loop.

**hint** · [SEM-073](language/10-compile-time-rules.md) · not in test code · found in Microsoft's own code (CRONUS): 38 of 774

When the third customer fails, the first two are written, and whoever starts it again does them twice.

```cal
REPEAT
  Customer.MODIFY;
  COMMIT;
UNTIL Customer.NEXT = 0;
```

Better:

```cal
REPEAT
  Customer.MODIFY;
UNTIL Customer.NEXT = 0;
COMMIT;
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

### key-changed-in-loop

Finds loops that change a field of the key by which they go, and save the record.

**hint** · [SEM-077](language/10-compile-time-rules.md) · found in Microsoft's own code (CRONUS): 12

`NEXT` looks for the record behind the values that the record has now. Change a copy, or announce it with `FINDSET(TRUE,TRUE)`.

```cal
Customer.SETCURRENTKEY(Name);
IF Customer.FINDSET THEN
  REPEAT
    Customer.Name := 'Z';
    Customer.MODIFY;
  UNTIL Customer.NEXT = 0;
```

Better:

```cal
Customer.SETCURRENTKEY(Name);
IF Customer.FINDSET THEN
  REPEAT
    Customer2 := Customer;
    Customer2.Name := 'Z';
    Customer2.MODIFY;
  UNTIL Customer.NEXT = 0;
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

## cal:translations

Our own: texts that differ between languages.

### placeholders-differ

Finds translations with other placeholders than the original.

**warning** · [SEM-057](language/10-compile-time-rules.md) · found in Microsoft's own code (CRONUS): not counted: it has one language

Users of that language do not see the value, or read `%2`.

```cal
PaidMsg@1100 : TextConst 'ENU=%1 has paid %2.;DEU=%1 hat bezahlt.';
```

Better:

```cal
PaidMsg@1100 : TextConst 'ENU=%1 has paid %2.;DEU=%1 hat %2 bezahlt.';
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

## cal:unused

Our own: what nothing in the project uses.

### unused-object

Finds objects that nothing in the project uses. Web services, job queues, layouts in the database and extensions are not seen.

**hint** · [RES-030](language/09-name-resolution.md) · only in a check of the whole project · found in Microsoft's own code (CRONUS): not counted: nobody uses all of the standard application

Old code has to be read, compiled and upgraded too. **C/AL: Check the Whole Project**, **C/AL: Show Unused Code** and `cal-check` find it; typing does not.

```cal
// No other object of the project names codeunit 50002.
```

Better:

```cal
// The object is deleted, or something runs it.
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

### unused-field

Finds fields that nothing in the project uses. Web services, layouts in the database and extensions are not seen.

**hint** · [RES-030](language/09-name-resolution.md) · only in a check of the whole project · found in Microsoft's own code (CRONUS): not counted

As for objects. Before a field goes, look into the database: it may hold data.

```cal
// No code, page, report or key names the field.
```

Better:

```cal
// The field is deleted, or something shows it.
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

### unused-function

Finds functions that others may call, but nothing in the project does. Web services, job queues and extensions are not seen.

**hint** · [RES-030](language/09-name-resolution.md) · only in a check of the whole project · found in Microsoft's own code (CRONUS): not counted

As for objects. A `LOCAL` function that nothing calls is faded in the editor, without any rule.

```cal
// No code calls the function, and no event runs it.
```

Better:

```cal
// The function is deleted, or something calls it.
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)

### useless-silencing

Finds comments // cal-off and // cal-ignore-rule that silence nothing any more.

**hint** · [FMT-061](language/01-source-format.md) · found in Microsoft's own code (CRONUS): none: the comment is ours

The comment says that something is wrong here, and it no longer is.

```cal
// cal-off commit-in-loop: each customer counts for itself
Customer.MODIFY;
```

Better:

```cal
Customer.MODIFY;
```

[Switch it off or change it](#change-a-rule) · [All rules](#all-rules)
