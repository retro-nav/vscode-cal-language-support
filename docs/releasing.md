# Making a release

You make it by hand; merging releases nothing.

1. Wait until the CI run of the newest commit on `main` is green.
2. On GitHub choose **Actions → Release → Run workflow**, with the branch `main`. The workflow [release.yml](../.github/workflows/release.yml) takes the time as the version, builds and checks extension and image, **pushes the image** `ghcr.io/retro-nav/cal-check` with that version and as `latest`, and makes a **draft** release with the `.vsix`. It stops when the commit has not passed CI on `main`.
3. Open the draft under **Releases**, write what is new, and press **Publish**. That also makes the tag.

- **Write for people who write C/AL.** The version does not say whether something breaks, so the notes must: new rules, changed settings, other results of `cal-check`.
- The image is there from step 2 on, before you publish the draft. If you drop the draft, delete that version of the image too, and start again: `latest` then moves to the new one.
- These notes are the only place that tells about changes. `CHANGELOG.md` of the extension leads there.

## The version

The extension and `cal-check` have the same one: the time in UTC as `yyyy.mmdd.hhmm`, without leading zeros. `2026.1231.1542` is 31 December 2026, 15:42; `2027.105.907` is 5 January 2027, 09:07. It has three numbers because the Marketplace takes no more, and refuses `01`. In the repository the version stays `0.1.0`.

## The first release

- What stands in the [status](status.md#open) as needed before publishing must be settled before the workflow is started.
- Afterwards make the image public in the settings of the package, which cannot be undone.
- The Marketplace is not connected to the workflow. Upload the `.vsix` of the release by hand, as the publisher `retro-nav`: [Manage](https://marketplace.visualstudio.com/manage) → **New extension → Visual Studio Code**, and **Update** for later versions. Do it only when the repository is public, because the pictures and links of the page lead there.
