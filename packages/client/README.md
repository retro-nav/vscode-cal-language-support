# C/AL Language for Dynamics NAV

Work on exported Dynamics NAV objects in VS Code: navigation, completion, error checking and code rules for **C/AL**, the language of C/SIDE. Made for NAV 2018; also reads objects from NAV 2013 to Business Central 14. For AL and `.al` files, use Microsoft's AL Language extension.

![The description of a FlowField with its formula in words, then a jump to the field in its table](images/navigate.gif)

## Quick start

1. In C/SIDE, export your objects as text: **File > Export**, type *Text Format*.
2. Open the folder in VS Code. One file with everything, or one file for each object: both work.
3. Open an object. The status bar says **C/AL**, and object numbers show their names.

No NAV server, database or setting is needed. You import and compile in C/SIDE as before.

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

39 optional [code rules](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md) find what compiles and still goes wrong, such as `COMMIT` in a loop or a text that is too long for its field. They are off until your project has a `cal-rules.yaml`: run **C/AL: Project Settings…** to create it. Do you disagree with a finding? Change its rule from the light bulb, or allow one exception with a comment above the line: `// cal-ignore-rule commit-in-loop`.

![A COMMIT in a loop is explained, and its rule is switched off from the light bulb](images/rules.gif)

### What `cal-rules.yaml` can say

Write only what differs from the usual. Everything is optional, and an empty file already switches all rules on:

```yaml
files:
  - Objects/**/*.cal
numberRanges:
  - 50000..99999
languages: [ENU, DEU]

rules:
  text-too-long: error
  commit-in-loop: off # our jobs restart where they stopped
  ms:readability: off
  complex-function:
    severity: warning
    limit: 25
    objectTypes: [Codeunit]
```

| Name | Says | Without it |
| --- | --- | --- |
| `files` | where the C/AL files are: folders or patterns, from the folder of this file on | every folder is searched |
| `numberRanges` | which objects and fields are yours; rules judge nothing else | everything is yours |
| `encoding` | the code page of the exports, such as `cp850` | `auto`: tells Unicode, 850 and 1252 apart |
| `languages` | which languages every text and caption should have | translations are not checked |
| `completeWorkspace` | `true`: the whole database is here, so hover says of other objects that they do not exist | `false` |
| `tests` | which test code is yours, by `numberRanges` or `versionTags`; some rules do not count there | only what is recognised anyway |
| `rules` | what is different for a [rule or a family of rules](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/rules.md) | every rule is on, as serious as usual |

A rule or family is `off`, `hint`, `warning` or `error`, or has lines of its own with any of `severity`, `objectTypes` and `numberRanges`; `complex-function` also takes `limit`. What a rule says for itself counts before its family. A pattern that begins with `*` needs quotes: `"**/*.cal"`. Names are completed while you type if you have Red Hat's YAML extension; **C/AL: Project Settings…** needs nothing.

## Start with old code

Thousands of old findings? Accept them once, and see only new ones:

1. Run **C/AL: Check the Whole Project** and choose *Accept What Is New*. This writes the baseline, `cal-baseline.json`.
2. Commit that file. What it lists is not marked any more, and fails no build.
3. When old findings are repaired, run the check again and choose *Remove What Is Repaired*.

[How to maintain the baseline](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/cal-check.md#the-baseline)

## Check every change on the build server

`cal-check` is the same check without an editor, as a container for GitHub Actions, GitLab and Azure DevOps. It reads the same `cal-rules.yaml`, and fails the build when a change brings a new mistake:

```
Objects/COD50010.cal:27:7: warning too-many-key-values: GET gets 2 values, but the primary key of table 'Berth' has 1.
Objects/COD50010.cal:48:15: error unknown-name: There is no '"Open Fee"' that can be used here.
```

[Set up cal-check](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/cal-check.md)

## Good to know

| If | Then |
| --- | --- |
| letters such as ä or ł look wrong | choose the code page of your C/SIDE computer in `cal.encoding` |
| there is too much between the lines | switch hints and counts off in the settings, under *In the Code* |
| you never want to see one kind of problem | add its name to `cal.problems.off`: `unused-variable` hides all unused variables |
| you want to see only your own objects judged | set your number range, such as `50000..99999`, in **C/AL: Project Settings…** |
| you rename something | look through the preview and keep a backup: the result has not been tried in C/SIDE yet |
| something does not work | run **C/AL: Report a Problem**. It collects versions and settings, never source code |

This is an early version. The extension never sends anything anywhere.

[Everything it does, with the limits](https://github.com/retro-nav/vscode-cal-language-support/blob/main/docs/features.md) · [What is new](https://github.com/retro-nav/vscode-cal-language-support/releases) · [Source code](https://github.com/retro-nav/vscode-cal-language-support) · [Problems and ideas](https://github.com/retro-nav/vscode-cal-language-support/issues)

Free and open source, [AGPL 3.0 or later](https://www.gnu.org/licenses/agpl-3.0.html); the C/AL you edit stays yours. Not affiliated with Microsoft.
