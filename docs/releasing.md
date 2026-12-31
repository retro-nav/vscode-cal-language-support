# Making a release

Merging makes it. When a pull request into `main` has text under **What is new**, and all checks have passed on `main`, the workflow [release.yml](../.github/workflows/release.yml)

1. takes the time as the version,
2. pushes the image `ghcr.io/retro-nav/cal-check` with that version and as `latest`,
3. makes the release on GitHub, with its tag, the `.vsix`, and that text as its notes.

Without text there is no release: for documents, tests, or a change that shall wait. Commits pushed to `main` without a pull request make none either, but the next release holds them.

- **Write for people who write C/AL.** The version does not say whether something breaks, so the notes must: new rules, changed settings, other results of `cal-check`.
- **Forgotten or wrong text?** Before the release: edit the description of the merged pull request, and run all jobs of the newest run on `main` again. An older run releases nothing, because it would publish old code as the newest version. After it: edit the release.
- **Several merges at once** become one release with all their notes.
- These notes are the only place that tells about changes. `CHANGELOG.md` of the extension leads there.

## The version

The extension and `cal-check` have the same one: the time in UTC as `yyyy.mmdd.hhmm`, without leading zeros. `2026.1231.1542` is 31 December 2026, 15:42; `2027.105.907` is 5 January 2027, 09:07. It has three numbers because the Marketplace takes no more, and refuses `01`. In the repository the version stays `0.1.0`.

## The first release

- What stands in the [status](status.md#open) as needed before publishing must be settled before a text is merged.
- Afterwards make the image public in the settings of the package, which cannot be undone.
- The Marketplace is not connected: its publisher account does not exist yet.
