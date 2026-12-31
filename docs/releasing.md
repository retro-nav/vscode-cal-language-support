# Making a release

You make it by hand; merging releases nothing.

1. Wait until the CI run of the newest commit on `main` is green.
2. On GitHub choose **Actions → Release → Run workflow**, with the branch `main`. The workflow [release.yml](../.github/workflows/release.yml) takes the time as the version, builds and checks extension and image, **pushes the image** `ghcr.io/retro-nav/cal-check` with that version and as `latest`, and makes a **draft** release with the `.vsix`. It stops when the commit has not passed CI, or when `main` has moved on meanwhile; then start it again.
3. Open the draft under **Releases**, edit it, replace *(write this before you publish)* with what is new, and publish it. That also makes the tag, and **uploads the extension to [the Marketplace](#the-marketplace)**.

- **Write for people who write C/AL.** The version does not say whether something breaks, so the notes must: new rules, changed settings, other results of `cal-check`.
- The image is there from step 2 on, before you publish the draft. If you drop the draft, delete that version of the image too, and start again: `latest` then moves to the new one.
- These notes are the only place that tells about changes. `CHANGELOG.md` of the extension leads there.

## The version

The extension and `cal-check` have the same one: the time in UTC as `yyyy.mmdd.hhmm`, without leading zeros. `2026.1231.1542` is 31 December 2026, 15:42; `2027.105.907` is 5 January 2027, 09:07. It has three numbers because the Marketplace takes no more, and refuses `01`. In the repository the version stays `0.1.0`.

## The Marketplace

The first version was uploaded by hand on 2026-12-31. Later ones are uploaded by [publish.yml](../.github/workflows/publish.yml), as soon as you publish the draft: the same `.vsix` that the release holds.

- **It needs no key.** The Marketplace trusts this workflow by a policy: [Manage](https://marketplace.visualstudio.com/manage) → `retro-nav` → **Trusted Publishing**, with the owner `retro-nav`, the repository `vscode-cal-language-support` and the workflow `publish.yml`. Whoever renames one of them makes a new policy.
- **When it fails,** open the run under **Actions** and choose **Re-run failed jobs**. A version that is there already is left alone. Or upload the `.vsix` by hand: **Update** beside the extension on the same page.
- **A release cannot be taken back** from those who have it already. Repair a mistake with a new version.
- The upload has not run on GitHub yet: look at it after the next release.
