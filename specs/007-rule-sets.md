# 007 Rule sets

Milestone 7. The owner decided the [questions](#decided-by-the-owner) on 2026-12-30. Follows [006](006-unused-and-untranslated.md) and [ADR 0006](../docs/decisions/0006-code-rules.md). New rules for code that compiles: first what fails while the program runs, then locking, then what CodeCop and Microsoft's C/AL guidelines ask for. Rules can be switched in families.

**Requirements:** F-RUL-7, F-RUL-10, and what it changes in F-RUL-2.
**Rules:** `TYP-036`, `SEM-054`, `SEM-061`, `SEM-062`, `SEM-074` to `079`, `SEM-100`, `SEM-101`, `SEM-110` to `119`, `OBJ-066`.

## How the rules were chosen

About 280 rules were read: all 93 of [CodeCop](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/developer/analyzers/codecop) and the 17 of [UICop](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/developer/analyzers/uicop), 136 of [ALCops](https://alcops.dev/docs/analyzers/), 38 of [CompanialCop](https://github.com/Companial/CompanialCop), and the titles of Microsoft's 55 [C/AL guidelines](https://alguidelines.dev/docs/navpatterns/3-cal-coding-guidelines/). A rule is chosen when

1. it makes sense in C/AL of NAV 2018. Most of what is left out is about AL, or about how a page looks;
2. Microsoft's help, a message of NAV or its compiler proves the fact under it (SEM-100). Rules about taste say that they are;
3. CRONUS has little of it, or it begins as a hint;
4. we do not find it already.

## The new rules

*CRONUS* is what the checks themselves find in 55,587 functions. All numbers, also of what they looked at, are in [chapter 10](../docs/language/10-compile-time-rules.md#how-often-microsoft-does-it).

### Fails while the program runs

| Name | Finds | Family, and its model | CRONUS | At first |
| --- | --- | --- | --- | --- |
| `text-too-long` | a value that may be longer than the text or code it is assigned to: another field or variable, a constant, or a sum of them. `COPYSTR` with a length makes it safe. In `T := T + ','` only what is added counts. A value whose length nobody knows is not reported | `ms:design`, AA0139 | 50 | warning |
| `page-in-transaction` | a page that waits for the user (`RUNMODAL`), or a report with a request page, after a write that has certainly happened, without `COMMIT` between them | `cal:transactions` | 0 | warning |
| `run-result-in-transaction` | `IF CODEUNIT.RUN(…)`, whose result is used, after such a write | `cal:transactions` | 0 | warning |
| `write-in-try-function` | `INSERT`, `MODIFY`, `DELETE` and their like in a `[TryFunction]`, directly in its code | `alcops:platform`, PC0040 | 0, in the 138 try functions that can be told | warning |
| `temporary-record-for-page` | `SETRECORD` with a temporary record. The help forbids it, and CRONUS does it, so it became a hint | `alcops:platform`, PC0036 | 6 of 152 | hint |
| `fields-do-not-fit` | `TRANSFERFIELDS` between two known tables that have different types under one field number | `alcops:platform`, PC0020 | 0 of 555 | warning |

### Locks others, or finds the wrong records

| Name | Finds | Family, and its model | CRONUS | At first |
| --- | --- | --- | --- | --- |
| `question-in-transaction` | `CONFIRM` or `STRMENU` after a write or `LOCKTABLE`: others wait until the user has answered | `cal:transactions` | 4 | hint |
| `key-changed-in-loop` | a loop that changes a field of its key (`SETCURRENTKEY`), and saves it: `NEXT` may pass over records. Planned as `filtered-field-changed`; the help speaks of the key and not of the filter, and a filter on another field does no harm | `cal:transactions` | 12 | hint |
| `value-as-filter` | `SETFILTER(F,Rec.Name)` with an ordinary field: a `&`, `(` or `*` in its value becomes a sign of the filter. `SETRANGE` takes a value. Whether `'%1'` does is not known ([OQ-19](../docs/language/open-questions.md)). Fields called *filter* or *totaling* hold filters on purpose | `alcops:platform`, near PC0019 | 147 | hint |

### Asked for by CodeCop and the C/AL guidelines

| Name | Finds | Family, and its model | CRONUS | At first |
| --- | --- | --- | --- | --- |
| `text-not-translatable` | words written directly in `MESSAGE`, `ERROR` or `CONFIRM` instead of in a text constant | `ms:localizability`, AA0216 | 0 | warning |
| `assigned-not-used` | a local variable that gets values, and that nobody reads. Not when the value comes from a call | `ms:design`, AA0206 | 17 | hint |
| `name-hides-another` | a local variable or parameter with the name of a global one, or of a field that is seen in the same place | `ms:design`, AA0198, AA0202, AA0244, AA0245 | 2,613 | hint |
| `asserterror-outside-tests` | `ASSERTERROR` in code that is no test | `ms:design`, AA0161 | 0 | hint |
| `needless-strsubstno` | `ERROR(STRSUBSTNO(…))`, and the same with `MESSAGE` and `CONFIRM`, which fill placeholders themselves | `ms:design`, AA0231 | 325 | hint |
| `object-by-number` | `PAGE.RUN(21)` instead of `PAGE::"Customer Card"` | `alcops:linter`, LC0003; guideline *Named Invocations* | 0 | hint |
| `nested-with` | `WITH` inside of `WITH` | `ms:readability`, AA0040 | 4 | hint |
| `compared-with-true` | `= TRUE` and `= FALSE` | `ms:readability`; guideline *Unnecessary TRUE/FALSE* | 70 | hint |
| `temporary-without-temp` | a temporary record without *Temp* in its name | `ms:readability`, AA0073 | 68 | hint |
| `needless-begin` | `BEGIN` and `END` around a single statement, unless they decide to which `IF` an `ELSE` belongs | `ms:readability`, AA0005 | 709 | hint |
| `complex-function` | a function or trigger that is hard to follow, by [cognitive complexity](#how-hard-a-function-is-to-follow) | `alcops:linter`, LC0090; guideline *Cyclomatic Complexity* | 1,610 functions | hint |

`name-hides-another` finds the most, in 1 of 80 local variables. It is built all the same: CodeCop asks for it, it is a hint, and it has its own switch.

### How hard a function is to follow

`complex-function` adds up what makes a reader stop, as [LC0090](https://alcops.dev/docs/analyzers/lintercop/lc0090/) of ALCops does for AL, so that numbers of C/AL and AL can be compared. The idea is Sonar's.

| In the code | Adds |
| --- | --- |
| `IF`, `CASE`, `FOR`, `FOREACH`, `WHILE`, `REPEAT` | 1, and 1 more for each of these that it stands in |
| `ELSE IF` | 1, however deep |
| `ELSE`, the branches of a `CASE`, `WITH`, `BEGIN` | nothing |
| a run of the same operator, `AND`, `OR` or `XOR`, anywhere: `A AND B AND C` is one run, `A AND B OR C` two | 1 for each run |
| a function that calls itself | 1 |
| an `IF` without `ELSE` that only leaves: `EXIT`, `ERROR`, `BREAK`, `FIELDERROR`, `CurrReport.SKIP` and their like | nothing for the `IF` |

- **The limit is an option,** the first that a rule has: `complex-function: { limit: 20 }`. More than that is found; without it the limit is 15. It is a whole number from 1 on. A limit on a rule that has none is a mistake, and so is one on a family.
- **The message names both numbers,** the baseline neither: a function that was accepted stays accepted when it grows. To see it again, take its entry out.
- **Functions that call each other in a circle** add nothing: one file does not show it.

## All of CodeCop

| What becomes of it | Rules |
| --- | --- |
| **We have it:** 10 | AA0131, AA0136, AA0137, AA0181, AA0211, AA0224, AA0228, AA0233, AA0448, AA0462 |
| **Built now:** 12, as 9 rules | AA0005, AA0040, AA0073, AA0139, AA0161, AA0198, AA0202, AA0206, AA0216, AA0231, AA0244, AA0245 |
| **Later:** makes sense, but needs more knowledge of how values flow, of keys, or proof | AA0022, AA0150, AA0175, AA0194, AA0204, AA0205, AA0207, AA0210, AA0213, AA0214, AA0217, AA0222, AA0232, AA0240 |
| **Later:** captions, tooltips, formats and application areas; they belong together, and with F-TRN-4 | AA0189, AA0199, AA0200, AA0201, AA0218, AA0219, AA0220, AA0221, AA0223, AA0225, AA0226, AA0471, AA0472, AA0473, AA0474 |
| **Not planned:** blanks, lines, order and names; a formatter would do that better, and C/SIDE has its own way | AA0001, AA0002, AA0003, AA0008, AA0013, AA0018, AA0021, AA0072, AA0074, AA0100, AA0203, AA0237, AA0470 |
| **Not in C/AL:** about AL, its extensions, files, API pages and newer platforms | AA0050, AA0051, AA0052, AA0053, AA0087, AA0101, AA0102, AA0103, AA0104, AA0105, AA0106, AA0215, AA0227, AA0230, AA0234, AA0235, AA0241, AA0242, AA0243, AA0246, AA0247, AA0248, AA0249, AA0250, AA0251, AA0252, AA0475, AA0476, AA0477 |

Where the C/AL guidelines and CodeCop disagree, C/AL wins: AA0008 wants empty parentheses, *Unnecessary Function Parenthesis* wants none.

## Families

```yaml
rules:
  ms:readability: off
  nested-with: warning
  cal:transactions:
    severity: error
    objectTypes: [Codeunit]
```

1. **A family stands in `rules` like a rule,** and takes the same values. What a rule says for itself counts before what its family says, wherever the two stand in the file; what it leaves open, its family decides. A rule that says anything but `off` is on, also when its family is off.
2. **A name with a colon that is no family is a mistake,** marked like an unknown rule.
3. **A family says nothing about how serious a rule is** unless the file does. An empty file means what it meant before.
4. **The list that changes the file** groups the rules by family, and says where each family comes from.
5. **Reports name the family** where the format has a place for it, such as tags in SARIF. The code of a rule stays as it is, so no baseline changes.

The 19 rules that exist get their families too:

| Family | Rules that exist |
| --- | --- |
| `ms:design` | `field-not-calculated` (AA0211), `placeholder-without-value` (AA0131), `findset-without-loop` (AA0181), `findfirst-before-loop` (AA0233) |
| `ms:localizability` | `formula-in-one-language` (AA0462), `untranslated-name` (AA0448), `option-captions-differ` (AA0224) |
| `alcops:platform` | `too-many-key-values` (PC0013), `filter-as-value` (PC0003), `calculated-in-loop` (PC0035) |
| `alcops:linter` | `count-compared-with-zero` (LC0081), `missing-translation` (LC0091) |
| `cal:transactions` | `locked-after-reading`, `commit-in-loop` |
| `cal:translations` | `placeholders-differ` |
| `cal:unused` | `unused-object`, `unused-field`, `unused-function`, `useless-silencing` |

`ms:ui` and the other families of ALCops stay empty, and are not offered before they have a rule.

## Behaviour

1. **What is certain:** *after a write* means on every way through the function. A write in one branch of an `IF` counts only for what follows in that branch. A write in another function is not seen: the message claims nothing about it.
2. **Temporary records** are no transaction. If nobody can tell whether a record is temporary, such as a `VAR` parameter, nothing is said (SEM-100).
3. **An update brings findings.** A project that has a rule file gets the new rules with a new version, because every rule is on unless the file says otherwise. All rules about style begin as hints, and `cal-check` fails only from *warning* on. The six new warnings can turn a green build red, so the release notes list them.
4. **Test code:** `text-not-translatable`, `write-in-try-function` and `question-in-transaction` are silent there (OBJ-066).
5. **Everything else is as before:** ranges, baseline, `// cal-off`, reports, and the same findings in the editor and on the command line.

### Changing the file from a list

The command *Project Settings* (F-RUL-10) lists what `cal-rules.yaml` holds and changes it. Lists of VS Code, no page of our own. [Why, and for whom](../docs/research/settings.md).

1. The file is the only place where a value stands: nothing is copied to or from the settings of VS Code, whose pages say that the file counts first.
2. Only the value changes; comments, order, quotes and blank lines stay, and blanks inside of a line may become uniform. A change that would delete a comment, because one stands inside or above what goes, is refused with a way to the file. The change can be undone, and is saved at once.
3. What cannot stand in the file is refused while typing. A folder without C/AL can: it is marked in the file, as when somebody writes it there. What the file leaves out, and the settings of VS Code have, is shown as theirs, since `cal-check` does not see it. A file with a mistake is opened at the mistake, and not changed.
4. A family changes the lines of its rules too, or its own line would do nothing. A new severity keeps the limits of a rule; `off` removes them.
5. The settings page of VS Code has three groups: *Project*, whose settings the file overrules, *In the Code* and *Problems*. Who changes one of the first group changes the file too, if there is one, and a message says so; only the window in front writes, because a change of the user's settings reaches every window, also those of other projects. Without a file, the first such change in a window offers to create it, and says that this switches the rules on: a file that appears by itself would do that to everybody in the project. The command *Write My Settings into cal-rules.yaml*, linked at each setting of that group, writes all that somebody has set; without a file it asks first, and creates it. What nobody has set stays as the file has it. The page does not show what the file says: for that the extension would have to write into the settings of everybody who opens the project. The list leads back to the page for what only one person sees.

### One page about all rules

`docs/rules.md` is written by a tool from the table in the code, so that it cannot fall behind: for each rule its name, family, original ID with a link, what it finds and why, its count in CRONUS, and an example in C/AL before and after. The examples are cases of our own, and are checked. The editor links each finding to its rule there once the repository is public.

## Settled first

| Question | What we know | What follows |
| --- | --- | --- |
| Which dialogs does an open write transaction forbid? | C/SIDE's messages say it of `RunModal`, of reports with a request form, and of `CodeUnit.Run` when its result is used. The help does not repeat it | rules only for those. `CONFIRM` is not named, so it is a hint about locking |
| What forbids writing in a try function? | the [help](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/handling-errors-by-using-try-functions): a run-time error, unless the server is configured otherwise; and what was written is not rolled back | the message names the setting |
| Does a `Code` that is too long fail like a `Text`? | the help shows it for [`Text`](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/text-data-type), and is silent about `Code` | compiled code assigns to both with the same operation (TYP-036), so both are warnings |
| Does a value that is too long for a parameter fail as well? | compiled code uses another operation there, and nobody knows what it does | silent |
| Does `NEXT` follow a field that was changed? | the help: it moves by the current key, the filters and the values in the record, and `FINDSET` has a parameter for changing the key | only fields of the key count, and the message says *may* |
| `GUID` compared with `''`, `Code` compared with small letters | neither is in CRONUS, and the help says of the first only that a `GUID` and a `Text` can be compared | not built |

## Acceptance

| # | Given | Then |
| --- | --- | --- |
| H1 | each new rule: one case that fires, and one for each reason to be silent | found; silence |
| H2 | a write in one branch and the page in the other; `COMMIT` between them; a temporary record; a `VAR` parameter; a write in a loop | silence, silence, silence, silence, judged by behaviour 1 |
| H3 | `Text[20]` from `Text[30]`, from `COPYSTR(…,1,20)`, `COPYSTR(…,1,MAXSTRLEN(…))`, a constant of 20 and of 21 letters, an unlimited `Text`, `FORMAT` | found; silence, silence, silence, found; silence, silence |
| H4 | a family off and one of its rules on; the other way round; both orders in the file | the rule decides |
| H5 | `ms:desing`, `ms`, a family with an unknown value | marked at its place; exit code 2 |
| H6 | the rule files of milestones 5 and 6 | mean what they meant |
| H7 | a baseline made before this milestone | fits, and only findings of new rules are new |
| H8 | CRONUS and 220 real files | each finding of a new warning is looked at by a person: all are real, or the rule becomes a hint or goes. Every rule has its count in chapter 10 |
| H9 | 220 real files | editor and command line find the same (`corpus-editor`) |
| H10 | 300 MB; one key in a large object | at most a tenth more processor time than before; the budgets of Q-PER hold |
| H11 | `docs/rules.md` | is what the tool writes, and has an example for every rule |
| H12 | each line of the table of `complex-function`; a limit of 1, of 0, of `"many"`, on another rule, on a family | the number that the table gives; found, mistake, mistake, mistake, mistake |
| H13 | a setting, a rule, a family and a limit changed from the list; a value that cannot be; a file with a mistake | the file has the value and its comments, and is saved; refused while typing; nothing changes (`project-settings.test.ts`, `rule-file.test.ts`, `test-vscode`) |

## What is not proven

| What | What we do |
| --- | --- |
| that a rule is useful to somebody. A count shows only that Microsoft avoids something | every rule can be switched off, and hints fail no build |
| the trial counts: written quickly, and part of the declarations in CRONUS is guessed from compiled code | counted again by the checks |
| how a finding behaves in the running NAV: we cannot run C/AL (D16) | only what Microsoft writes, in its help or its messages, becomes a warning |
| the rights to the C/AL guidelines, whose site reserves all rights, and to CompanialCop, whose page names no licence | we take the idea and name the source; words, examples and tests are ours ([ADR 0004](../docs/decisions/0004-provenance.md)) |

## Not in this milestone

Quick fixes for the new rules. A formatter. Rules for captions, tooltips and pages (UICop). Other rules with a limit. Writes that another function makes. Rules of users. `rulesUpTo` (F-RUL-9). Switching a rule off for one line by a comment (F-RUL-11).

## Rules without a case

| Rule | Why |
| --- | --- |
| TYP-036 | the cases of SEM-062 show it |
| SEM-101 | is measured on real code (H8) |

## Work order

1. *Done:* **Settle** the questions above, and write the rules of the language with their evidence.
2. *Built:* **Families:** the file, the action, the schema, the reports (H4 to H7), with the 19 rules that exist; and `complex-function` with its option (H12). `rules.test.ts` and `complexity.test.ts` prove them; `rule-families.ts` has their names. In 125 files of `cal-open-library` six functions are over the limit.
3. *Built:* **Fails while the program runs:** the lengths of texts first, which nothing in the core knows yet; then transactions; then the others (H1 to H3).
4. *Built:* **Locks others, or finds the wrong records.**
5. *Built:* **CodeCop and the guidelines:** counted first.
6. *Built:* **`docs/rules.md`** (H11); `rule-page.test.ts` proves its examples. Speed and real files (H8 to H10) are measured.
7. *Built after the audit:* **The list that changes the file** (F-RUL-10, H13).
8. *Done:* The [audit](../docs/status.md#audit-of-milestone-7). After it comes the first release.
9. *Built after the audit:* **An exception in the code** (F-RUL-11): `// cal-ignore-rule commit-in-loop` for the next line with code. Only for rules: what C/SIDE refuses keeps `// cal-off`, which asks for a reason. The case `FMT-061-rules-ignored-for-a-line` and `rules.test.ts` prove it.

Each step is reviewed before the next begins.

## Decided by the owner

On 2026-12-30:

| Question | Decision |
| --- | --- |
| Are the 19 new rules the right ones? | yes, and one more: [how hard a function is to follow](#how-hard-a-function-is-to-follow), with a limit that the project sets |
| New rules are on after an update, and seven of them (six, as built) are warnings. Is that right? | yes |
| Families of our own | `cal:transactions`, `cal:translations`, `cal:unused` |
| Is CompanialCop a source with a family of its own? | no. Nearly all that fits C/AL is in CodeCop or ALCops too, and its page names no licence. Where it has the same rule, `docs/rules.md` may name its ID |
