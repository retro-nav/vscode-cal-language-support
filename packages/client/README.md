# C/AL Language for Dynamics NAV

Work on exported Dynamics NAV objects in VS Code: navigation, completion, error checking and code rules for **C/AL**, the language of C/SIDE. Made for NAV 2018; also reads objects from NAV 2013 to Business Central 14. For AL and `.al` files, use Microsoft's AL Language extension.

![The description of a FlowField with its formula in words, then a jump to the field in its table](images/navigate.gif)

## Quick start

1. In C/SIDE, export your objects as text: **File > Export**, type *Text Format*.
2. In VS Code choose **File > Open Folder…**, and the folder with the export. One file with everything, or one file for each object: both work.
3. Open an object. The status bar says **C/AL**, and object numbers show their names.

You need VS Code 1.100 or later, and no NAV server, database or setting. You import and compile in C/SIDE as before.

**To run a command** such as **C/AL: Project Settings…**, press `Ctrl+Shift+P` (on a Mac `Cmd+Shift+P`) and type `C/AL`.

## Create a baseline

Old code has findings, often thousands. The baseline, `cal-baseline.json`, is the list of those that your project accepts: they are not marked and fail no build, so what you do see is new. Create it once, at the start:

1. Run **C/AL: Project Settings…**, and choose *Create cal-rules.yaml*. Do this first: without the file no code rule counts, and the baseline would miss what the rules find.
2. In the list, choose *Your own numbers* and type them, such as `50000..99999`. Switch off the rules that you do not want. `Esc` closes the list.
3. Run **C/AL: Check the Whole Project**. A message says how many findings are new. Choose *Show Problems* to look through them.
4. Run the check again, and choose *Accept What Is New* in the message. This writes `cal-baseline.json`, and a message says how many findings it accepts. If the button is missing, the message says why, such as a file that could not be checked.
5. Commit `cal-rules.yaml` and `cal-baseline.json`.

After repairs, check again and choose *Remove What Is Repaired*. [How to maintain the baseline](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/cal-check.md#the-baseline)

## Troubleshooting

| If | Then |
| --- | --- |
| there are far too many findings | set your number ranges, then [create a baseline](#create-a-baseline) |
| the status bar says *Plain Text*, not *C/AL* | see whether the first line of the file is like `OBJECT Table 18 Customer`. If not, export again as *Text Format* |
| letters such as ä or ł look wrong | do not save: that would damage them. Set `cal.encoding` to the code page of your C/SIDE computer, such as `cp852`, then run **C/AL: Check the Encoding of This File** |
| there is too much between the lines | switch hints and counts off in the settings, under *In the Code* |
| a rule finds what you do not mind | choose its rule from the light bulb, or run **C/AL: Project Settings…**. This counts for the whole project |
| one place is right as it is | between `BEGIN` and `END`, write `// cal-ignore-rule commit-in-loop: why` above the line, with the name of the rule. [For captions, variables and whole functions](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/features.md#allow-one-exception) |
| other marks disturb you, such as unused variables | add the name behind the message to `cal.problems.off`: `unused-variable`. This counts only in the editor |
| you want to see only your own objects judged | set your number range, such as `50000..99999`, in **C/AL: Project Settings…** |
| you rename something | look through the preview and keep a backup: the result has not been tried in C/SIDE yet |
| something does not work | run **C/AL: Report a Problem**. It collects versions and settings, never source code |

## Find your way

Go to a table, field or function with `F12`, also from a bare number such as `Record 18`. **C/AL: Go to Object…** takes `t18` or `cod80`.

## Find every use

Press `Shift+F12` before you change a field, function or object. Every table has a `No.`; this finds only the one you mean: in code, formulas, relations, keys and event subscribers. The number of uses stands above each field and function.

![Every use of the field No. of one table: in a formula, in a relation of another table, and in code](images/references.gif)

## Write

Completion knows the fields of this record and the values of this option, and adds quotes where a name needs them.

![Completing a field, and then the value of an option](images/complete.gif)

## Catch mistakes before C/SIDE does

Misspelt names, a semicolon before `ELSE`, too many arguments: marked while you type, often with a quick fix (`Ctrl+.`). When an object is not in your folder, it is not called an error.

![A misspelt function is marked, and repaired from the light bulb](images/fix.gif)

## Agree on rules in your team

39 optional [code rules](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md) find what compiles and still goes wrong, such as `COMMIT` in a loop or a text that is too long for its field. They are off until your project has a `cal-rules.yaml`: run **C/AL: Project Settings…** to create it. Do you disagree with a finding? Change its rule from the light bulb, or [allow one exception](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/features.md#allow-one-exception) with a comment.

![A COMMIT in a loop is explained, and its rule is switched off from the light bulb](images/rules.gif)

### What `cal-rules.yaml` can say

Write only what differs from the usual. Everything is optional, and an empty file already switches all rules on. This example has every setting once:

```yaml
files: # folders or patterns
  - Objects/**/*.cal
numberRanges: # your own objects and fields
  - 50000..99999
encoding: cp850
languages: [ENU, DEU]
completeWorkspace: false
tests: # your own test code
  numberRanges: [90000..90999]
  versionTags: [MYTEST]

rules:
  text-too-long: error
  commit-in-loop: off # our jobs restart where they stopped
  ms:readability: off # a whole family
  complex-function:
    severity: warning
    limit: 25
    objectTypes: [Codeunit, Page]
    numberRanges: [50000..59999]
```

| Name | Says | Without it |
| --- | --- | --- |
| `files` | where the C/AL files are, from the folder of this file on: `Objects` is all that is in it, `Objects/*.cal` only the files of that folder, `Objects/**/*.cal` those of its subfolders too | every folder is searched |
| `numberRanges` | which objects and fields are yours; rules judge nothing else | everything is yours |
| `encoding` | the code page of the exports: `auto`, `cp437`, `cp737`, `cp775`, `cp850`, `cp852`, `cp855`, `cp857`, `cp858`, `cp866`, `windows1250`, `windows1251`, `windows1252`, `windows1253`, `windows1254`, `windows1257` | `auto`: tells Unicode, 850 and 1252 apart |
| `languages` | which languages every text and caption should have, with three capital letters | translations are not checked |
| `completeWorkspace` | `true`: the whole database is here, so hover says of other objects that they do not exist | `false` |
| `tests` | which objects are your test code, such as helper codeunits, beside those recognised anyway. These rules are silent there: `asserterror-outside-tests`, `commit-in-loop`, `question-in-transaction`, `write-in-try-function`, `text-not-translatable`, `untranslated-name`, `missing-translation` | subtype `Test` or `TestRunner`, numbers 130000..139999, and the tag `Test` in *Version List* |
| `tests.numberRanges` | by the numbers of the objects | none |
| `tests.versionTags` | by whole tags in *Version List* | none |
| `rules` | what is different for a rule or a family of rules | every rule is on, as serious as usual |

A rule or family is `off`, `hint`, `warning` or `error`. Or it has lines of its own, each of them optional:

| Name | Says | Without it |
| --- | --- | --- |
| `severity` | `hint`, `warning` or `error` | as the family says, or as usual |
| `objectTypes` | counts only in these: `Table`, `Page`, `Report`, `Codeunit`, `Query`, `XMLport`, `MenuSuite`, `Form`, `Dataport` | all types |
| `numberRanges` | counts only for these objects and fields | all that are yours |
| `limit` | only for `complex-function`: more than this is found | 15 |

What a rule says for itself counts before its family. These are all of them:

| Family | Usually a warning | Usually a hint |
| --- | --- | --- |
| `ms:design` | [`field-not-calculated`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#field-not-calculated), [`text-too-long`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#text-too-long), [`placeholder-without-value`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#placeholder-without-value) | [`findfirst-before-loop`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#findfirst-before-loop), [`findset-without-loop`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#findset-without-loop), [`needless-strsubstno`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#needless-strsubstno), [`assigned-not-used`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#assigned-not-used), [`name-hides-another`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#name-hides-another), [`asserterror-outside-tests`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#asserterror-outside-tests) |
| `ms:localizability` | [`formula-in-one-language`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#formula-in-one-language), [`option-captions-differ`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#option-captions-differ), [`untranslated-name`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#untranslated-name), [`text-not-translatable`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#text-not-translatable) | – |
| `ms:readability` | – | [`nested-with`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#nested-with), [`compared-with-true`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#compared-with-true), [`temporary-without-temp`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#temporary-without-temp), [`needless-begin`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#needless-begin) |
| `alcops:platform` | [`write-in-try-function`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#write-in-try-function), [`fields-do-not-fit`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#fields-do-not-fit), [`too-many-key-values`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#too-many-key-values), [`filter-as-value`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#filter-as-value) | [`temporary-record-for-page`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#temporary-record-for-page), [`calculated-in-loop`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#calculated-in-loop), [`value-as-filter`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#value-as-filter) |
| `alcops:linter` | [`missing-translation`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#missing-translation) | [`count-compared-with-zero`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#count-compared-with-zero), [`object-by-number`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#object-by-number), [`complex-function`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#complex-function) |
| `cal:transactions` | [`page-in-transaction`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#page-in-transaction), [`run-result-in-transaction`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#run-result-in-transaction) | [`question-in-transaction`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#question-in-transaction), [`locked-after-reading`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#locked-after-reading), [`commit-in-loop`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#commit-in-loop), [`key-changed-in-loop`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#key-changed-in-loop) |
| `cal:translations` | [`placeholders-differ`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#placeholders-differ) | – |
| `cal:unused` | – | [`unused-object`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#unused-object), [`unused-field`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#unused-field), [`unused-function`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#unused-function), [`useless-silencing`](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md#useless-silencing) |

A pattern that begins with `*` needs quotes: `"**/*.cal"`. Names are completed while you type if you have Red Hat's YAML extension; **C/AL: Project Settings…** needs nothing.

## Check every change on the build server

`cal-check` is the same check without an editor, as a container for GitHub Actions, GitLab and Azure DevOps. It reads the same `cal-rules.yaml`, and fails the build when a change brings a mistake that is not in [the baseline](#create-a-baseline):

```
Objects/COD50010.cal:27:7: warning too-many-key-values: GET gets 2 values, but the primary key of table 'Berth' has 1.
Objects/COD50010.cal:48:15: error unknown-name: There is no '"Open Fee"' that can be used here.
```

[Set up cal-check](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/cal-check.md)

## More

This is an early version. The extension never sends anything anywhere.

[Settings, and which your team shares](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/features.md#settings) · [Everything it does, with the limits](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/features.md) · [What is new](https://github.com/retro-nav/vscode-cal-language-support/releases) · [Source code](https://github.com/retro-nav/vscode-cal-language-support) · [Problems and ideas](https://github.com/retro-nav/vscode-cal-language-support/issues)

Copyright © 2026 C/AL Language for Dynamics NAV contributors. Free and open source, [AGPL 3.0 or later](https://www.gnu.org/licenses/agpl-3.0.html); the C/AL you edit stays yours. Not affiliated with Microsoft.
