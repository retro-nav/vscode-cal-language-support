# Everything the extension does

For daily use, with the limits of each feature. New here? The [short description](../packages/client/README.md) has pictures.

[Reading](#reading) · [Finding your way](#finding-your-way) · [Writing](#writing) · [Errors](#errors) · [Code rules and project settings](#code-rules-and-project-settings) · [Allow one exception](#allow-one-exception) · [Files and encodings](#files-and-encodings) · [Settings](#settings)

## Reading

- **Colours** that know where they are: `{ }` is a comment inside code and structure outside it, and a caption *Begin-Total* is not a keyword.
- **Outline and breadcrumbs**: fields, keys, controls, actions, data items and elements as a tree, with their triggers and all functions.
- **Folding and smart selection** for objects, sections, entries, functions, blocks, comments and `//#region`.
- **Hints** show what the export leaves out:

  ```
  Cust@1000 : Record 18;        ← Customer
  ERROR(Text001,Name);          ← %1 is blocked.
  ```

  Four more can be switched on: parameter names (`cal.hints.parameterNames`), numbers of options (`cal.hints.optionNumbers`), the record behind a name in `WITH` (`cal.hints.withRecords`), and temporary records (`cal.hints.temporaryRecords`).

- **Hover** says what a name is and why: the field with its number, type, options and formula in words, or the parameter that hides a global. For platform functions: signature, what they do, and a link. Properties and triggers say what they are for.
- **`Rec` and names without a record**: `Name` alone, or `MODIFY` alone, means something else in each place, and hover, `F12`, completion, references, rename and checks follow it:

  | Where | `Name` or `MODIFY` alone belongs to |
  | --- | --- |
  | a table; a page with a `SourceTable` | `Rec`. `xRec` is known too, and `CurrPage` with its controls |
  | `OnRun` of a codeunit with a `TableNo` | `Rec`. In its other functions there is no `Rec`, as in NAV |
  | a trigger of a data item in a report | the record of that data item, not of the one around it |
  | the request page of a report | its own `Rec`, if it has a `SourceTable` |
  | inside `WITH Customer DO` | `Customer`; of several `WITH`, the innermost that has the name |

  A local variable or parameter comes before a field of `Rec`. Where it is not proven what NAV does, hover shows both meanings, and nothing is marked as an error: a name that both a `WITH` record and a local variable have, or both `Rec` and a global variable. In an XMLport, the `Rec` of the request page is not known. To see the record behind each name in `WITH`, switch on `cal.hints.withRecords`.
- **Occurrences** of the same variable or field, not of the same word; `BEGIN` with its `END`, a loop with its `BREAK`.
- **Struck through**: tables and fields that are obsolete.
- **Faded**: variables, text constants, parameters and local functions that nothing uses, and code that never runs. Parameters of event publishers, subscribers and test handlers are left alone, because somebody else decides them.

## Finding your way

- **Go to Definition** from names and from numbers, in code, formulas, relations and links. *Go to Type Definition* leads from a variable to its table, page or codeunit, and `Fields!` in a report layout to its column.
- **Find All References** by meaning, not by spelling: in code, formulas, relations, keys, links and event subscribers.
- **C/AL: Go to Object…** and the symbol search find `t18`, `cod80` or a part of a name.
- **Call hierarchy**: who calls a function and what it calls, step by step across the workspace, and through events to their subscribers.
- **How often it is used**, above objects, functions and fields; a click shows the list. In more than 50 MB of C/AL it says *show uses* instead of a number. Above a table also the pages that show it. In files with more than 5,000 fields the fields have none. Switch it off with `cal.lenses.uses`.
- **Events**: from a publisher to its subscribers and back, with the number of subscribers above the publisher.
- **C/AL: Who Writes or Reads This Table** lists every `INSERT`, `MODIFY`, `DELETE` and read of the table at the cursor, and says which are on temporary records.

## Writing

- **Completion** knows what belongs where: the fields of this record, the members of this option, objects by name. It puts quotes only where a name needs them. Type `Record cust` and choose *Customer* to get `Record 18`; choose an object that has no variable yet, and the variable is added with a free number. In properties it offers what this kind of field, control or data item can have, with its values, and in formulas and links the fields of the right table.
- **Parameters** of the function you are calling, with the current one marked. For `STRSUBSTNO(Text001,…)` they are named by the translator's note: *%1 = customer name*.
- **Quick fixes** (the light bulb): remove the semicolon before `ELSE`, put comparisons in parentheses, correct a misspelt name, declare a missing variable, give an event subscriber the parameters of its event.
- **Rename** (preview) for variables, parameters, functions and fields, across the workspace: with quotes where they are needed, in properties, keys and event subscribers too. You see every change first. A name that would mean something else anywhere is refused. Names inside texts, as in `SETVIEW`, are not found. The result has not been tried in C/SIDE yet, so keep a backup.

## Errors

- **Syntax errors as you type**, one for each mistake:

  ```
  IF Customer.GET(No) THEN
    Found := TRUE;      ← Remove the ';': it ends the IF, so this ELSE has nothing to belong to.
  ELSE
    Found := FALSE;
  ```

- **Errors that C/SIDE would report**: a name that does not exist, too many or too few arguments, a variable declared twice, `EXIT(value)` where nothing is returned, code in an event publisher. Only what is certain: when a table or object is not in your folder, nothing is said about it. Each kind can be switched off in `cal.problems.off`, or, inside a function or trigger, with a comment and a reason behind its `BEGIN`:

  ```
  BEGIN
    // cal-off unknown-name: comes with the add-in
  ```

- **Missing objects are no errors.** If your folder does hold the whole database, say so with `cal.completeWorkspace`: then hover says that such an object does not exist.
- **Deleted objects**: when you delete the file of an object in the editor, or cut out an object that the file had when you opened it, and save, every place that still names it is marked until you repair it or bring the object back. Switching branches marks nothing, nor does saving while the workspace is still being read.

## Code rules and project settings

- **Code rules**, for a project that wants them: they are about code that compiles and does something else than it seems to, such as a `COMMIT` in a loop, or a text that is too long for its field. [All 39 rules, with examples](rules.md). No rule counts until `cal-rules.yaml` stands in the root of your project: run **C/AL: Project Settings…** to create it. It holds only what differs from the usual, so a new one is almost empty. [What it can say](../README.md#what-cal-rulesyaml-can-say).
- **Project settings**: the same command lists everything that `cal-rules.yaml` holds, with its value now: the folders with C/AL, your own numbers, the code page, the languages, test code, and for each rule or whole family whether it is off, how serious it is, and for which object types and numbers it counts. Search, choose, done: the file is saved, and `cal-check` on the build server reads the same one. The light bulb on a finding leads to its rule, and the gear above the open file to the list. What only you see, such as hints and counts, stands in the settings of VS Code instead, under *In the Code*. You can also write in the file yourself, where names are completed if you have Red Hat's YAML extension. A rule's own line counts before the line of its family; the list changes both.
- **One exception**: a comment in the code, which counts in the editor and on the build server. [How to write it](#allow-one-exception).
- **Old findings**: `cal-baseline.json`, beside the rule file, holds what a project accepts. It is not shown again; one more of the same kind is. [How to create and maintain it](cal-check.md#the-baseline).
- **The whole project at once**: **C/AL: Check the Whole Project** looks at every file, shows among the problems what is new, and offers to accept it or to remove from the baseline what was repaired.
- **Your own objects**: write their numbers in `cal.numberRanges`, or in the rule file, such as `50000..99999`, and names from all other objects are shown in italics.
- **Test code** is judged differently: a `COMMIT` in a loop or an untranslated name is normal there. Test codeunits, test runners, Microsoft's test toolkit and the tag `Test` in `Version List` are recognised; add your own with `cal.tests.numberRanges` and `cal.tests.versionTags`.
- **Unused code**: **C/AL: Show Unused Code** lists the objects, fields and functions that nothing in your project uses, and those that nothing names but that there is a reason to keep, with the reason. Filter it as in NAV: `50000..99999|37`, `<>0`, `*post*`, and words such as `table`, `field` or `kept`. With a rule file the check of the whole project reports them too, as hints, a little later than the rest, and the editor fades them. Web services, job queues, report layouts in the database and extensions are not seen, so review the list before you delete anything.

  ```
  PROCEDURE Moor@1();                             ← Nothing in this project uses function 'Moor'.
  Sunk@1000 : TextConst 'ENU=The boat has sunk.'; ← The DEU text is missing, so users read another language.
  ```

- **On the build server** the program [`cal-check`](cal-check.md) finds the same as the editor, and reports it to GitHub, GitLab or Azure DevOps. It comes as a container: [set it up](cal-check.md).

### Allow one exception

```
REPEAT
  PostOne(SalesHeader);
  // cal-ignore-rule commit-in-loop: each order counts for itself
  COMMIT;
UNTIL SalesHeader.NEXT = 0;
```

| Found | Do |
| --- | --- |
| in a statement between `BEGIN` and `END` | `// cal-ignore-rule commit-in-loop: why` on a line above it |
| at a local variable or parameter, or by `complex-function` | `// cal-off name-hides-another: why` directly behind the `BEGIN` of the function. The reason is required |
| at a global variable, a missing translation or option captions, or as an unused object, field or function | no comment works: accept it in the [baseline](cal-check.md#the-baseline) |

- Write such a comment only between `BEGIN` and `END`: C/SIDE does not keep it elsewhere.
- `cal-ignore-rule` counts for the next line with code, not for the whole statement, and never for its own line.
- Several rules stand with commas between them. A misspelt name is marked.
- A comment that hides nothing any more is found by the rule `useless-silencing`.

## Files and encodings

- `.cal` files open as C/AL. A `.txt` or `.nav` file does when its first line is an object header, such as `OBJECT Table 18 Customer`. Upper and lower case make no difference: `.CAL`, `.TXT` and `.NAV` work the same.
- **Encodings**: warns when a file is opened in the wrong code page, before saving can damage the captions. **C/AL: Check the Encoding of This File** checks it again, for example after you have changed `cal.encoding`.

## Settings

Open the settings of VS Code (`Ctrl+,`, on a Mac `Cmd+,`) and search for `cal.`. There are three places:

| Where | For whom | What |
| --- | --- | --- |
| *User* in the settings | you, in every folder | everything in the table below |
| *Workspace* in the settings | whoever opens this folder in VS Code | the same |
| `cal-rules.yaml` | everybody in the project, and the build server | the first five of the table, and the [code rules](#code-rules-and-project-settings). It comes before the other two |

| Setting | Default | What it does |
| --- | --- | --- |
| `cal.encoding` | `auto` | The code page of your NAV exports. Change it when letters such as ä or ł look wrong |
| `cal.numberRanges` | empty | The numbers of your own objects, such as `50000..99999`. Empty: all objects are yours |
| `cal.completeWorkspace` | off | The folder holds every object of the database, so hover says of an object that is not here that it does not exist |
| `cal.tests.numberRanges` | empty | The numbers of your own test code, such as `90000..90999` |
| `cal.tests.versionTags` | empty | Tags in `Version List` that mark your own test code, beside `Test` |
| `cal.hints.objectNames` | on | The name of an object behind its number: `Record 18 Customer` |
| `cal.hints.textConstants` | on | What a text constant says, where it is used |
| `cal.hints.parameterNames` | `off` | The name of the parameter before an argument: for `literals` only, or for `all` |
| `cal.hints.optionNumbers` | off | The number of an option: `Status::Released 1` |
| `cal.hints.withRecords` | off | The record that a name inside `WITH` belongs to |
| `cal.hints.temporaryRecords` | off | Where a change stays in memory because the record is temporary |
| `cal.lenses.uses` | on | How often an object, function or field is used, above it |
| `cal.lenses.events` | on | How many functions subscribe to an event, above its publisher; and whose event it is, above a subscriber |
| `cal.problems.off` | empty | Kinds of problems that you do not want to see, by the name behind each message in the *Problems* view: with `unused-variable`, no unused variable is marked any more. `cal-check` reports them all the same |

The settings page has an example for each.

**Share the first five with your team:**

- **C/AL: Write My Settings into cal-rules.yaml** writes those that you have set, and creates the file after asking. Each of the five has a link to it on the settings page.
- Without the file, the first change of one of them offers to create it.
- With the file, a change on the settings page is written into it as well, and a message says so.
- The settings page does not show what the file says. **C/AL: Project Settings…** does, and it changes the code rules too.
