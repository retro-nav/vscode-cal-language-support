# C/AL Language for Dynamics NAV

A VS Code extension for C/AL, the programming language of Microsoft Dynamics NAV (Navision), and `cal-check`, which finds the same mistakes on a build server. Made for NAV 2018; also reads objects from NAV 2013 to Business Central 14.

**Not released yet.** Milestones 1 to 7 are built; [status](docs/status.md) says what is open.

## What it does

**Find your way.** Hover says what a field is, with its formula in words; `F12` goes to its table.

![The description of a FlowField with its formula in words, then a jump to the field in its table](packages/client/images/navigate.gif)

**Write.** Completion knows the fields of this record and the values of this option, and adds the quotes.

![Completing a field, and then the value of an option](packages/client/images/complete.gif)

**Catch mistakes before C/SIDE does.** They are marked while you type, often with a quick fix.

![A misspelt function is marked, and repaired from the light bulb](packages/client/images/fix.gif)

**Agree on rules in your team.** 39 optional [rules](docs/rules.md) find what compiles and still goes wrong, in the editor and on the build server.

![A COMMIT in a loop is explained, and its rule is switched off from the light bulb](packages/client/images/rules.gif)

## Use it

| Read | For |
| --- | --- |
| [The extension](packages/client/README.md) | what it does, in pictures, and how to start |
| [All features](docs/features.md) | every feature with its limits |
| [Code rules](docs/rules.md) | what each rule finds and why, with examples |
| [cal-check](docs/cal-check.md) | checking C/AL on a build server |

To try it before the release, build it with Docker, the only thing you need:

```
docker compose --profile tools run --rm install
docker compose --profile tools run --rm package
```

Then choose **Extensions: Install from VSIX…** in VS Code, and `dist/cal-language.vsix`.

## Work on it

1. [AGENTS.md](AGENTS.md): the rules of this repository and all commands. Everything runs in Docker.
2. [Status and handover](docs/status.md): where the project stands and what comes next.
3. [Product requirements](specs/product.md): what is built, and in which order.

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

[GNU AGPL 3.0 or later](LICENSE). Use it freely, also at work; the C/AL code you edit with it stays entirely yours. If you build this software into another product, that product must be open source too. [Details](docs/decisions/0005-licence.md)

The folder `corpus/cal-open-library` is Microsoft's and stays under [its own MIT licence](corpus/cal-open-library/LICENSE). It is used for tests and is not part of the extension.

Independent project, not affiliated with Microsoft.
