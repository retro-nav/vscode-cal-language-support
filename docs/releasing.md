# Making a release

You make it by hand; merging releases nothing.

1. Wait until the CI run of the newest commit on `main` is green.
2. On GitHub choose **Actions → Release → Run workflow**, with the branch `main`. The workflow [release.yml](../.github/workflows/release.yml) takes the time as the version, builds and checks extension and image, **pushes the image** `ghcr.io/retro-nav/cal-check` with that version and as `latest`, and makes a **draft** release with the `.vsix`. It stops when the commit has not passed CI, or when `main` has moved on meanwhile; then start it again.
3. Open the draft under **Releases**, edit it, replace *(write this before you publish)* with what is new, and publish it. That also makes the tag.

- **Write for people who write C/AL.** The version does not say whether something breaks, so the notes must: new rules, changed settings, other results of `cal-check`.
- The image is there from step 2 on, before you publish the draft. If you drop the draft, delete that version of the image too, and start again: `latest` then moves to the new one.
- These notes are the only place that tells about changes. `CHANGELOG.md` of the extension leads there.

## The version

The extension and `cal-check` have the same one: the time in UTC as `yyyy.mmdd.hhmm`, without leading zeros. `2026.1231.1542` is 31 December 2026, 15:42; `2027.105.907` is 5 January 2027, 09:07. It has three numbers because the Marketplace takes no more, and refuses `01`. In the repository the version stays `0.1.0`.

## Publishing for the first time

1. Look through [what is open](status.md#open). Nothing there may still be needed before publishing.
2. Check that the repository is public. The pictures and links of the extension's page lead there.
3. Make the image public: on GitHub, in the settings of the package `cal-check`, change its visibility. **This cannot be undone.** Until then nobody can run the commands in our pages.
4. Make a release, as above.
5. Upload the `.vsix` of the release to the Marketplace as the publisher `retro-nav`: [Manage](https://marketplace.visualstudio.com/manage) → **New extension → Visual Studio Code**.
6. Open the page of the extension there, and check that its five pictures are shown.
7. Name the Marketplace where only the `.vsix` is named: *Install the extension* in the [readme](../README.md), and the notes in [release.yml](../.github/workflows/release.yml). Correct the first lines of the [status](status.md) too.

For later versions repeat step 4, then choose **Update** on the same page of the Marketplace. The workflow does not upload there.
