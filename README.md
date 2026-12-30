# C/AL Language for Dynamics NAV

A VS Code extension for C/AL, the programming language of Microsoft Dynamics NAV (Navision). Made for NAV 2018; also reads objects from NAV 2013 to Business Central 14.

Independent project, not affiliated with Microsoft.

**Status:** milestones 1 and 2 are built and not released: colours, outline, folding, syntax errors, encodings, hover, go to definition, search for objects, and hints. Milestone 3 is built and being reviewed: completion, signatures, references, events, record calls and report layouts.

## Where to start

| Read | For |
| --- | --- |
| [cal-check](docs/cal-check.md) | checking C/AL on a build server |
| [Status and handover](docs/status.md) | where the project stands, what is decided and what is open |
| [Product requirements](specs/product.md) | what will be built, and in which order |
| [Code rules](docs/rules.md) | what each rule finds and why, with examples |
| [Language specification](docs/language/README.md) | what C/AL is: rules with evidence |
| [Why C/AL is different](docs/language/why.md) | the reason behind each C/AL-specific decision |
| [Roadblocks](docs/roadblocks.md) | what can stop this project, and what we do about it |
| [Open questions](docs/language/open-questions.md) | what still needs a C/SIDE client to settle |
| [Catalogs](catalog/README.md) | platform functions, properties, triggers as data |
| [NAV 2018 as evidence](tools/product/README.md) | how to get C/SIDE's data and the CRONUS database locally |
| [Conformance cases](conformance/README.md) | mistakes that are easy to make when reading C/AL, and why each matters |
| [Tooling inventory](docs/research/tooling-inventory.md) | everything C/AL tools can do, and what we take on |
| [Engineering lessons](docs/research/engineering-lessons.md) | what makes such tools slow, wrong or silent |
| [Editor features](docs/research/editor-features.md) | what other language plugins offer, and what C/AL needs |
| [Settings](docs/research/settings.md) | when developers go to the settings, and what follows for ours |
| [001 Syntax](specs/001-syntax.md) | the first milestone in detail; then [002 Meaning](specs/002-meaning.md) and [003 Writing](specs/003-writing.md) |

## Decisions

| ADR | Decision |
| --- | --- |
| [0001](docs/decisions/0001-implementation-language.md) | TypeScript for everything, hand-written parser |
| [0003](docs/decisions/0003-docker-only-toolchain.md) | Docker-only toolchain |
| [0004](docs/decisions/0004-provenance.md) | independent implementation, named sources |
| [0005](docs/decisions/0005-licence.md) | AGPL 3.0: free to use, derived products must be open source |

## Licence

[GNU AGPL 3.0 or later](LICENSE). Use it freely, also at work; the C/AL code you edit with it stays entirely yours. If you build this software into another product, that product must be open source too. [Details](docs/decisions/0005-licence.md)

The folder `corpus/cal-open-library` is Microsoft's and stays under [its own MIT licence](corpus/cal-open-library/LICENSE). It is used for tests and is not part of the extension.

## Development

Docker is the only prerequisite. Commands are in [AGENTS.md](AGENTS.md).
