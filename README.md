![C/AL Language: Dynamics NAV code in VS Code, checked again on the build server](packages/client/images/banner.png)

# C/AL Language for Dynamics NAV

Tools for C/AL, the programming language of Microsoft Dynamics NAV (Navision). They read objects exported as text, and need no NAV server and no database.

| | |
| --- | --- |
| **[VS Code extension](#in-the-editor)** | navigation, completion, errors while you type, and quick fixes |
| **[`cal-check`](#on-the-build-server-cal-check)** | checks the whole project on a build server, and fails the build when a change brings a new mistake |

Both share one engine and one rule file, so the build finds what the editor shows. Made for NAV 2018; they also read objects from NAV 2013 to Business Central 14.

**Install the extension:** get it from the [Marketplace](https://marketplace.visualstudio.com/items?itemName=retro-nav.cal-language), or search for *C/AL Language for Dynamics NAV* under *Extensions* in VS Code. Without the Marketplace, download the `.vsix` from the [releases](https://github.com/retro-nav/vscode-cal-language-support/releases) and run **Extensions: Install from VSIX…**. Then follow its [quick start](packages/client/README.md#quick-start).

**Set up `cal-check`:** it is a container, with [examples for GitHub, GitLab and Azure DevOps](docs/cal-check.md).

This is an early version. You can also [build both yourself](#build-it-yourself).

## How they work together

The Git repository of your project connects them. The extension and `cal-check` never talk to each other: both read the same files with the same engine.

```mermaid
flowchart LR
  nav["C/SIDE"] -->|"export as text"| repo["<b>Git repository</b><br/>C/AL objects<br/>cal-rules.yaml<br/>cal-baseline.json"]
  repo <-->|"read and edit"| editor["<b>VS Code extension</b><br/>on your computer"]
  repo -->|"check"| check["<b>cal-check</b> image<br/>on the build server"]
  editor --> marks["marks findings<br/>while you type"]
  check --> result["passes or fails<br/>the build"]
```

1. You export objects, and edit them in VS Code. The extension marks mistakes at once.
2. You commit the objects together with `cal-rules.yaml` and `cal-baseline.json`, and push.
3. The build server runs `cal-check` on the same files, and shows what it finds in GitHub, GitLab or Azure DevOps. What `cal-baseline.json` accepts does not fail the build.
4. You import the objects into C/SIDE and compile them there, as before.

Each works without the other. Without `cal-rules.yaml` both report errors and unused code, but no code rule counts.

## Start with a baseline

Old code has findings, often thousands. The baseline, `cal-baseline.json`, is the list of those that your project accepts: they are not marked in the editor and fail no build, so what you do see is new. Create it once, in VS Code. **To run a command** such as **C/AL: Project Settings…**, press `Ctrl+Shift+P` (on a Mac `Cmd+Shift+P`) and type `C/AL`.

1. Run **C/AL: Project Settings…**, and choose *Create cal-rules.yaml*. Do this first: without the file no code rule counts, and the baseline would miss what the rules find.
2. In the list, choose *Your own numbers* and type them, such as `50000..99999`. Switch off the rules that you do not want. `Esc` closes the list.
3. Run **C/AL: Check the Whole Project**. A message says how many findings are new. Choose *Show Problems* to look through them.
4. Run the check again, and choose *Accept What Is New* in the message. This writes `cal-baseline.json`, and a message says how many findings it accepts. If the button is missing, the message says why, such as a file that could not be checked.
5. Commit `cal-rules.yaml` and `cal-baseline.json`.

Or create it without an editor, once `cal-rules.yaml` is there:

```
docker run --rm -v "${PWD}:/project" ghcr.io/retro-nav/cal-check cal-check --accept
```

This works in PowerShell and in bash, not in the old command prompt (cmd).

**Never use `--accept` in a build:** it would accept every new mistake. After repairs, *Remove What Is Repaired* in VS Code or [`cal-check --update`](docs/cal-check.md#options) takes out what is gone. [How to maintain the baseline](docs/cal-check.md#the-baseline)

## In the editor

**Find your way.** Hover says what a field is, with its formula in words; `F12` goes to its table.

![The description of a FlowField with its formula in words, then a jump to the field in its table](packages/client/images/navigate.gif)

**Find every use.** `Shift+F12` on a field, function or object. Every table has a `No.`; this finds only the one you mean, in code, formulas, relations and keys.

![Every use of the field No. of one table: in a formula, in a relation of another table, and in code](packages/client/images/references.gif)

**Write.** Completion knows the fields of this record and the values of this option, and adds the quotes.

![Completing a field, and then the value of an option](packages/client/images/complete.gif)

**Catch mistakes before C/SIDE does.** They are marked while you type, often with a quick fix.

![A misspelt function is marked, and repaired from the light bulb](packages/client/images/fix.gif)

**Tune the rules.** When you disagree with a finding, change its rule from the light bulb.

![A COMMIT in a loop is explained, and its rule is switched off from the light bulb](packages/client/images/rules.gif)

More: [the extension](packages/client/README.md) and how to start, [all features](docs/features.md).

## On the build server: cal-check

`cal-check` is a container that checks every object in the repository, without an editor:

```
docker run --rm -v "${PWD}:/project" ghcr.io/retro-nav/cal-check cal-check
```

It prints what it finds:

```
Objects/COD50010.cal:27:7: warning too-many-key-values: GET gets 2 values, but the primary key of table 'Berth' has 1.
Objects/COD50010.cal:48:15: error unknown-name: There is no '"Open Fee"' that can be used here.
5 files. New: 1 errors, 1 warnings, 0 hints.
4 more are accepted by the baseline.
```

- **Only new findings count.** What [the baseline](#start-with-a-baseline) accepts fails no build.
- **Fail the build, or only report.** It ends with 1 when something new is found that is a warning or worse; [`--fail-on`](docs/cal-check.md#when-the-build-fails) changes that: `--fail-on error` lets warnings pass, `--fail-on never` only reports.
- **See findings where you review.** It reports to GitHub, GitLab and Azure DevOps, and writes SARIF and JUnit.

In GitHub Actions it is one step, and findings appear as annotations:

```yaml
- run: docker run --rm -v "${PWD}:/project:ro" ghcr.io/retro-nav/cal-check cal-check --format github
```

[The whole workflow for GitHub, GitLab and Azure DevOps, and all options](docs/cal-check.md)

## One rule file for both

39 optional [rules](docs/rules.md) find code that compiles and still goes wrong: a text that is too long for its field, a missing translation, a `COMMIT` in a loop. They are off until the project has a `cal-rules.yaml`. **C/AL: Project Settings…** in VS Code creates the file and changes it from a list. Commit it, and your team and the build judge alike.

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
| `ms:design` | [`field-not-calculated`](docs/rules.md#field-not-calculated), [`text-too-long`](docs/rules.md#text-too-long), [`placeholder-without-value`](docs/rules.md#placeholder-without-value) | [`findfirst-before-loop`](docs/rules.md#findfirst-before-loop), [`findset-without-loop`](docs/rules.md#findset-without-loop), [`needless-strsubstno`](docs/rules.md#needless-strsubstno), [`assigned-not-used`](docs/rules.md#assigned-not-used), [`name-hides-another`](docs/rules.md#name-hides-another), [`asserterror-outside-tests`](docs/rules.md#asserterror-outside-tests) |
| `ms:localizability` | [`formula-in-one-language`](docs/rules.md#formula-in-one-language), [`option-captions-differ`](docs/rules.md#option-captions-differ), [`untranslated-name`](docs/rules.md#untranslated-name), [`text-not-translatable`](docs/rules.md#text-not-translatable) | – |
| `ms:readability` | – | [`nested-with`](docs/rules.md#nested-with), [`compared-with-true`](docs/rules.md#compared-with-true), [`temporary-without-temp`](docs/rules.md#temporary-without-temp), [`needless-begin`](docs/rules.md#needless-begin) |
| `alcops:platform` | [`write-in-try-function`](docs/rules.md#write-in-try-function), [`fields-do-not-fit`](docs/rules.md#fields-do-not-fit), [`too-many-key-values`](docs/rules.md#too-many-key-values), [`filter-as-value`](docs/rules.md#filter-as-value) | [`temporary-record-for-page`](docs/rules.md#temporary-record-for-page), [`calculated-in-loop`](docs/rules.md#calculated-in-loop), [`value-as-filter`](docs/rules.md#value-as-filter) |
| `alcops:linter` | [`missing-translation`](docs/rules.md#missing-translation) | [`count-compared-with-zero`](docs/rules.md#count-compared-with-zero), [`object-by-number`](docs/rules.md#object-by-number), [`complex-function`](docs/rules.md#complex-function) |
| `cal:transactions` | [`page-in-transaction`](docs/rules.md#page-in-transaction), [`run-result-in-transaction`](docs/rules.md#run-result-in-transaction) | [`question-in-transaction`](docs/rules.md#question-in-transaction), [`locked-after-reading`](docs/rules.md#locked-after-reading), [`commit-in-loop`](docs/rules.md#commit-in-loop), [`key-changed-in-loop`](docs/rules.md#key-changed-in-loop) |
| `cal:translations` | [`placeholders-differ`](docs/rules.md#placeholders-differ) | – |
| `cal:unused` | – | [`unused-object`](docs/rules.md#unused-object), [`unused-field`](docs/rules.md#unused-field), [`unused-function`](docs/rules.md#unused-function), [`useless-silencing`](docs/rules.md#useless-silencing) |

A pattern that begins with `*` needs quotes: `"**/*.cal"`. Names are completed while you type if you have Red Hat's YAML extension; **C/AL: Project Settings…** needs nothing.

## Build it yourself

You need only Docker. Build both in a clone of this repository:

```
docker compose --profile tools run --rm install
docker compose --profile tools run --rm package
docker compose --profile tools build check-image
```

- **The extension:** in VS Code choose **Extensions: Install from VSIX…**, then `dist/cal-language.vsix`.
- **cal-check:** go to the folder with your exported objects, and run `docker run --rm -v "${PWD}:/project" cal-check cal-check`. The first `cal-check` is the image, the second the program.

## Work on it

1. [AGENTS.md](AGENTS.md): the rules of this repository and all commands. Everything runs in Docker, the tests with `docker compose --profile tools run --rm test`.
2. [Status and handover](docs/status.md): where the project stands and what comes next.
3. [Product requirements](specs/product.md): what is built, and in which order.
4. [Making a release](docs/releasing.md).

| Folder | Holds |
| --- | --- |
| `packages/core` | the parser, what names mean, and every check. Knows nothing of VS Code |
| `packages/workspace` | the index of all files, and checking them in threads |
| `packages/server`, `packages/client` | the language server and the extension |
| `packages/check` | `cal-check` |
| [`docs/language`](docs/language/README.md) | what C/AL is: rules with evidence, [why it is different](docs/language/why.md), and [open questions](docs/language/open-questions.md) |
| [`conformance`](conformance/README.md) | cases that are easy to read wrongly |
| [`catalog`](catalog/README.md) | platform functions, properties and triggers as data |
| [`docs/decisions`](docs/decisions/) | why it is built this way: [language](docs/decisions/0001-implementation-language.md), [Docker only](docs/decisions/0003-docker-only-toolchain.md), [sources](docs/decisions/0004-provenance.md), [licence](docs/decisions/0005-licence.md), [code rules](docs/decisions/0006-code-rules.md) |
| [`docs/research`](docs/research/) | other [tools](docs/research/tooling-inventory.md) and [editors](docs/research/editor-features.md), [lessons](docs/research/engineering-lessons.md), [settings](docs/research/settings.md), [readmes](docs/research/readme.md) |
| [`tools/product`](tools/product/README.md) | how to get NAV 2018's data locally, as evidence |

[Roadblocks](docs/roadblocks.md) lists what can stop the project.

## Licence

Copyright © 2026 C/AL Language for Dynamics NAV contributors

[GNU AGPL 3.0 or later](LICENSE). Use it freely, also at work; the C/AL code you edit with it stays entirely yours. If you build this software into another product, that product must be open source too. [Details](docs/decisions/0005-licence.md)

The folder `corpus/cal-open-library` is Microsoft's and stays under [its own MIT licence](corpus/cal-open-library/LICENSE). It is used for tests and is not part of the extension. The packages of others that are in the extension and in `cal-check` are listed with their licences in `THIRD-PARTY-NOTICES.txt`, which both contain.

Independent project, not affiliated with Microsoft.
