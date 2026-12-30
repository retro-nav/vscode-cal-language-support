# What a readme of an extension needs

Read on 2026-12-30: the readmes of rust-analyzer, Go, Error Lens, GitLens, Code Spell Checker, ESLint, Ruff, AL, Java, Prettier and Intelephense, and the guidelines of [VS Code](https://code.visualstudio.com/api/working-with-extensions/publishing-extension) and [JetBrains](https://plugins.jetbrains.com/docs/marketplace/best-practices-for-listing.html).

| Found | So ours |
| --- | --- |
| The clear ones open with one sentence: what it is, for which language | says C/AL and NAV first, and sends people with AL to the right place |
| Go tells in its quick start how to see that it works | three steps, and what the status bar says then |
| Ruff has one heading and one short recording for each action | four recordings, one action each |
| rust-analyzer needs 194 words, and links to its manual; Error Lens lists 76 settings | is short; details are in [features](../features.md), and settings on the page of VS Code |
| Recordings of Ruff take 4 to 5 seconds and up to 0.26 MB, those of Go 5 to 9 seconds and up to 3.9 MB; one of Java takes 83 seconds | recordings take 8 to 13 seconds and less than 0.4 MB |
| Pictures must come over https, and may not be SVG. JetBrains: default theme, readable text, nothing personal | GIF, the default dark theme, and objects made up for it: a harbour |

Who comes for the first time asks whether it is for their language and version, how it looks and what it needs. Who comes back wants to switch something off, or knows that something is wrong. That is our conclusion from how these pages are built; no source has asked developers.

## The recordings

They are in `packages/client/images`, and not in the package: the Marketplace loads them from GitHub, so **they are seen only once the repository is public**. They were made in the VS Code of `test-vscode`, 1000 by 570 pixels, with its *Screencast Mode* showing the keys. No NAV or CRONUS object may be seen in them.
