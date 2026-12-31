# What a readme of an extension needs

Read on 2026-12-30: the readmes of rust-analyzer, Go, Error Lens, GitLens, Code Spell Checker, ESLint, Ruff, AL, Java, Prettier and Intelephense, and the guidelines of [VS Code](https://code.visualstudio.com/api/working-with-extensions/publishing-extension) and [JetBrains](https://plugins.jetbrains.com/docs/marketplace/best-practices-for-listing.html).

| Found | So ours |
| --- | --- |
| The clear ones open with one sentence: what it is, for which language | says C/AL and NAV first, and sends people with AL to the right place |
| Go tells in its quick start how to see that it works | three steps, and what the status bar says then |
| Ruff has one heading and one short recording for each action | five recordings, one action each |
| rust-analyzer needs 194 words, and links to its manual; Error Lens lists 76 settings | is short; details are in [features](../features.md), and settings on the page of VS Code |
| Recordings of Ruff take 4 to 5 seconds and up to 0.26 MB, those of Go 5 to 9 seconds and up to 3.9 MB; one of Java takes 83 seconds | recordings take 8 to 14 seconds and less than 0.4 MB |
| Pictures must come over https, and may not be SVG. JetBrains: default theme, readable text, nothing personal | GIF, the default dark theme, and objects made up for it: a harbour |

Who comes for the first time asks whether it is for their language and version, how it looks and what it needs. Who comes back wants to switch something off, or knows that something is wrong. That is our conclusion from how these pages are built; no source has asked developers.

## The readme of the repository

Read on 2026-12-31: ShellCheck, Ruff, Biome, SQLFluff, LuaLS, rust-analyzer, Go, Terraform, clangd, Pyright and PHPStan. The first five are used in an editor and on the command line, as ours is.

| Found | So ours |
| --- | --- |
| Biome and ShellCheck say early that they work both in the editor and outside it | names both products in a table before anything else |
| ShellCheck and SQLFluff show what the checker prints, near the top | shows a real run of `cal-check` on the harbour |
| ShellCheck and Ruff have a step for the build server, ready to copy; Biome has the command for it | has the step for GitHub, and links to the others |
| Many open with a picture: SQLFluff and Biome a banner, PHPStan and rust-analyzer a logo, ShellCheck a terminal. Ruff shows a chart of its speed | opens with a banner: the logo, the name, and both products in one line |
| Ruff shows its configuration file | shows a short `cal-rules.yaml`, shared by both, and a table of what it can say |
| Terraform (4,200 words) and ShellCheck (2,600) hold the whole manual | keeps options and reports in [cal-check](../cal-check.md) |

## How pages are reviewed

The agent `docs-reviewer` (`.claude/agents/docs-reviewer.md`) reads our pages as a developer with a question. What it is built on, read on 2026-12-31:

| Found | So the agent |
| --- | --- |
| [Nielsen Norman Group](https://www.nngroup.com/articles/layer-cake-pattern-scanning/): people jump from heading to heading and skip the text between; of a list item they see about [two words](https://www.nngroup.com/articles/first-2-words-a-signal-for-scanning/) | looks at headings, first words and links alone, before it reads |
| [Diátaxis](https://diataxis.fr/): steps, reference and reasons serve different needs, and mixing them confuses | asks for one purpose at a time |
| [Google's style guide](https://developers.google.com/style/link-text): link texts make sense alone, with the important word first | holds links and headings against that |
| [A study of 393 readmes](https://arxiv.org/abs/1802.06997): many tell how to use a project, and not what it is for or its state | starts with the first screen |
| [UXAgent](https://arxiv.org/abs/2502.12561) lets simulated people do tasks on a page. How well they match real ones is not known | walks through questions, ties each finding to one that failed, and names what a real developer should confirm |
| [Claude Code](https://code.claude.com/docs/en/sub-agents): a narrow purpose, a short description, and only the tools it needs | can only read |

## The logo

A *C* with the letters *al* in its opening, and in it the compass needle of the N of Retro-NAV, in the colours of the organisation. It uses no sign of Microsoft. `icon.svg` and `banner.svg` in `packages/client/images` are the sources; the `.png` files are made from them in a browser, the banner at double size, because the Marketplace takes no SVG. Only `icon.png` goes into the package.

## The recordings

They are in `packages/client/images`, and not in the package: the Marketplace loads them from GitHub, so **they are seen only once the repository is public**. The service `record` makes them, after `package`, in the VS Code of `test-vscode`, with its *Screencast Mode* showing the keys; `docker compose --profile tools run --rm record node tools/recorder/record.ts fix` makes one. `tools/recorder/scenes.ts` says what happens in each, and `tools/recorder/harbour` holds the objects. Look at the result in `dist/recordings`, then copy it to `packages/client/images`. No NAV or CRONUS object may be seen in them.
