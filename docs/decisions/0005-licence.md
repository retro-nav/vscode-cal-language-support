# ADR 0005: Licence

**Status:** accepted, 2026-12-26

## Decision

[GNU AGPL 3.0 or later](https://www.gnu.org/licenses/agpl-3.0.html) (`AGPL-3.0-or-later`), text in [`LICENSE`](../../LICENSE). The extension is free for everyone, with an optional sponsor link. Sponsoring gives no additional rights.

The aim: anybody may **use** the extension, and whoever **builds a product from it** must publish that product's source too.

| Situation | Allowed? | Must publish source? |
| --- | :-: | :-: |
| using it at work, in a company, for a customer | yes | no |
| the C/AL code opened or edited with it | — | no. It stays its owner's, under any terms |
| changing it for use inside one's own company | yes | no |
| distributing a changed version | yes | yes |
| including its code in another product that is distributed | yes | yes, the whole combined product |
| offering a changed version as an online service | yes | yes, to the users of the service |
| selling it | yes | yes, so the buyer may pass it on free of charge |

## Why AGPL and not another

| Licence | Difference |
| --- | --- |
| GPL 3.0 | the same, but a product running on a server need not publish anything. A language server can easily be run that way |
| MPL 2.0, LGPL | only changes to our own files must be published; the product around them can stay closed |
| MIT | no such condition |
| PolyForm Noncommercial, Shield | forbid use at work, or competing products. Not open source |

## Limits

- **Separate programs.** Copyleft covers a *combined work*. A closed product that ships our unchanged language server as a separate program, and only exchanges standard messages with it, can probably stay closed; it must still pass on our source and licence. No common open-source licence prevents this with certainty.
- Some companies do not allow AGPL software to be built into their products. Using it as a tool is normally no problem.
- This is our reading, not legal advice.

## Consequences

- Every dependency must be compatible: MIT, BSD, ISC, Apache 2.0, MPL 2.0, LGPL and Blue Oak 1.0.0 are. The build stops at a package in our bundles with another licence, or without a licence text (`tools/build/third-party.ts`).
- We may only license what is ours: [ADR 0004](0004-provenance.md) applies without exception.
- Contributors keep their copyright and contribute under the same licence. Changing the licence later needs the agreement of all of them, unless they gave permission in advance.
- `package.json` states `"license": "AGPL-3.0-or-later"`, and the `.vsix` contains the licence text. It and the image of `cal-check` also contain `THIRD-PARTY-NOTICES.txt`, with the licences of the packages in them. The build writes it from what is really in the bundles.
- The copyright line is `Copyright © 2026 C/AL Language for Dynamics NAV contributors`. It stands in the readmes; `LICENSE` is the unchanged text of the AGPL.
