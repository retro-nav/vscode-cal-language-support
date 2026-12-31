# ADR 0004: Provenance

**Status:** accepted (project requirement), 2026-12-26

This is an independent implementation. Every fact must have a source we may name, and every line of code must be ours or properly licensed.

- **Language facts** come from Microsoft's NAV 2018 help (linked, not copied), Microsoft's MIT-licensed `cal-open-library`, and NAV 2018 itself, kept in a local cache ([how](../../tools/product/README.md)). Its licence forbids publishing it, so only names, numbers and yes/no answers enter the repository.
- **Practical experience** with NAV projects and C/AL tools is a source of *questions and rules*, recorded without naming projects, products or people, and without an evidence tag. Where Microsoft's help or CRONUS can confirm or contradict it, that decides.
- **No code, text, tests or fixtures** are copied from other C/AL tools, whatever their licence. We may read open-source ones and cite them.
- **Public C/AL projects** under an open licence are read as a test: [`tools/samples/sources.json`](../../tools/samples/sources.json) lists repository, commit, licence and files. They are downloaded into `samples/`, which is not committed; nothing from them enters the repository. A project's licence cannot cover Microsoft's own objects, so files that hold them, also renumbered, are not listed. Repositories without a licence are not downloaded by any tool; a fact about the syntax seen in one gets no evidence tag, and the repository is not named.
- **No customer code** in the repository: no objects, names, identifiers or screenshots. A bug found in private code is reduced to a new, minimal example.
- **Fixtures** are written by us or taken from `cal-open-library` with its licence notice. That library is in the repository, unchanged, in `corpus/cal-open-library`: commit `ed9b154`, with its `LICENSE`. It stays under the MIT licence. Nothing else in `corpus/` is committed.
- Facts known only from private exports get no evidence tag, and need our own fixture before they are relied on.
