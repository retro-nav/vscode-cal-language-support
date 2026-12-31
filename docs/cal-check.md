# cal-check: checking C/AL on a build server

For those who set up a build. `cal-check` finds what the VS Code extension shows, without an editor. It reads the C/AL exports in your repository, and needs no NAV, no database and no network.

The image is `ghcr.io/retro-nav/cal-check`. In a build, name a version too, `ghcr.io/retro-nav/cal-check:<version>`, so that an update never changes the build by itself. The versions are those of the [releases](https://github.com/retro-nav/vscode-cal-language-support/releases). The examples below leave it out.

[Start](#start) · [GitHub Actions](#github-actions) · [GitLab](#gitlab) · [Azure DevOps](#azure-devops) · [When the build fails](#when-the-build-fails) · [The baseline](#the-baseline) · [Options](#options)

## Start

1. Run **C/AL: Project Settings…** in VS Code. It writes `cal-rules.yaml` into the root of the project, and shows in a list what can be set: where the C/AL files are, which numbers are yours, the code page, and every rule. What you choose is saved in the file, and `cal-check` reads the same file, so commit it. Without this file no code rule counts.
2. Accept what the project has today, so that only new findings count, and commit `cal-baseline.json`, [the baseline](#the-baseline):

   ```
   docker run --rm -v "${PWD}:/project" ghcr.io/retro-nav/cal-check cal-check --accept
   ```

   This works in PowerShell and in bash, not in the old command prompt (cmd).

3. Let the build run `cal-check`, on [GitHub](#github-actions), [GitLab](#gitlab) or [Azure DevOps](#azure-devops). It ends with 1, and so fails the build, when a warning or an error is new.

## GitHub Actions

Write this into `.github/workflows/cal-check.yml`:

```yaml
name: cal-check
on: [push, pull_request]
jobs:
  cal-check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: docker run --rm -v "${PWD}:/project:ro" ghcr.io/retro-nav/cal-check cal-check --format github
```

Findings appear as annotations.

### Code scanning

To see the findings under *Security* too, use this file instead. It follows the documentation of GitHub and has not been tried there yet. Private repositories need *GitHub Code Security* for it.

```yaml
name: cal-check
on: [push, pull_request]
permissions:
  contents: read
  actions: read # only private repositories need it
  security-events: write
jobs:
  cal-check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      # without :ro, because the report is written into the project
      - run: docker run --rm -v "${PWD}:/project" ghcr.io/retro-nav/cal-check cal-check --format github --format sarif=cal.sarif
      - uses: github/codeql-action/upload-sarif@v4
        if: always() # also when cal-check has found something
        with:
          sarif_file: cal.sarif
```

## GitLab

Add this job to `.gitlab-ci.yml`. This follows the documentation of GitLab and has not been tried there yet.

```yaml
cal-check:
  image: ghcr.io/retro-nav/cal-check
  script:
    - cal-check --format text --format gitlab=gl-code-quality-report.json
  artifacts:
    when: always
    reports:
      codequality: gl-code-quality-report.json
```

## Azure DevOps

Add this to `azure-pipelines.yml`. It needs an agent that runs Linux containers. This follows the documentation of Azure DevOps and has not been tried there yet.

```yaml
container: ghcr.io/retro-nav/cal-check
steps:
  - script: cal-check --format azure --format junit=cal-check.xml
  - task: PublishTestResults@2
    condition: succeededOrFailed()
    inputs:
      testResultsFormat: JUnit
      testResultsFiles: cal-check.xml
```

## When the build fails

The exit code says why:

| Code | Means |
| :-: | --- |
| 0 | nothing new that is serious enough |
| 1 | something new that is serious enough, usually a warning or an error: repair it, or [accept it](#the-baseline) if it is meant to stay |
| 2 | not able to check: a mistake in `cal-rules.yaml`, `cal-baseline.json` or the options, a file that cannot be read or has something before its first object, such as the mark of a merge, a C/AL file that changed or vanished during the check, or no C/AL files at all |

**Choose what fails the build** with `--fail-on`. Only new findings count, never those in the baseline:

| Option | The build fails on |
| --- | --- |
| `--fail-on error` | errors |
| `--fail-on warning` (the default) | errors and warnings |
| `--fail-on hint` | errors, warnings and hints |
| `--fail-on never` | no finding; they are only reported |

For example, to start gently: `cal-check --fail-on error`.

When something could not be checked, it ends with 2, whatever `--fail-on` says and even if there are findings too. Codes 125 to 127 come from Docker: the container did not start.

## The baseline

`cal-baseline.json` is the list of findings that your project accepts. With old code there may be thousands; nobody repairs them all at once. What is in the list fails no build and is not marked in the editor, so what you do see is new. It stands beside `cal-rules.yaml` and belongs in Git.

**Create it** once, after you have chosen the rules in `cal-rules.yaml`: a rule that is off needs no accepted findings, and without that file the rules find nothing.

- In VS Code: run **C/AL: Check the Whole Project**, then choose *Accept What Is New* in its message. If you chose *Show Problems* first, run the check again.
- Or on the command line: `cal-check --accept`, as above.

**Maintain it:**

| When | Do |
| --- | --- |
| a change brings a new finding | repair it. Accept it only if it is meant to stay; for a single line, [a comment in the code](features.md#allow-one-exception) says why |
| old findings were repaired | *Remove What Is Repaired* in VS Code, or [`cal-check --update`](#options). Otherwise the same mistake could come back unnoticed. The check says how many there are |
| you switch a rule on, or a new version brings new rules | check, look through what is new, then accept the rest |
| you import a newer version of Microsoft's objects | [`cal-check --accept --from <folder>`](#options) with the original objects: then only what your own changes brought is new |
| Git reports a conflict in the file | take either side, then run the check again and accept or remove what it shows |

Commit the changed file together with the code, so that a review shows what was accepted. A build never uses `--accept` or `--update`: it would accept every mistake.

```json
{
  "version": 1,
  "accepted": {
    "Codeunit 50001": {
      "post / boat": { "unused-variable": { "boat": 1 } }
    }
  }
}
```

A finding is known by its object, its function, its rule and its code, not by its line: you can move and indent code, and rename files. In a renamed function they count as new. The number says how often it is accepted there. One more of the same in that function is new.

## Options

`cal-check [folder] [options]`; without a folder it checks the current one.

On your own computer, the container comes before the command. `cal-check --update` is then:

```
docker run --rm -v "${PWD}:/project" ghcr.io/retro-nav/cal-check cal-check --update
```

For `--from`, the container must see the other folder too:

```
docker run --rm -v "${PWD}:/project" -v "C:/Originals:/originals:ro" ghcr.io/retro-nav/cal-check cal-check --accept --from /originals
```

| Option | Does |
| --- | --- |
| `--format <name>[=<file>]` | writes a report: `text` (the default), `github`, `sarif`, `gitlab`, `azure` or `junit`. Without a file it goes to the output. It may stand several times |
| `--fail-on <severity>` | the least serious finding that fails the build: `error`, `warning` (the default), `hint` or `never`. [What each does](#when-the-build-fails) |
| `--update` | removes from the baseline what is not found any more |
| `--accept` | adds to the baseline what is new |
| `--accept --from <folder>` | the same for the files of another folder: with Microsoft's original objects, only what your changes brought is new |

- Other `.txt` and `.nav` files that are no C/AL are named and left out. So are links, which are not followed.
- Paths in a report begin at the current folder, so start it in the root of the repository, and name the project's folder if that is another one.
- Findings in objects outside your `numberRanges` are left out, except errors.
- What the editor shows faded or struck through, such as unused variables, is a hint in a report.
- *Unused* means that nothing in the project uses it. Web services, job queues, layouts in the database and extensions are not seen, so these findings are hints at first. If one file cannot be read, nothing is called unused.
- With `--accept --from`, use a folder with one version of the originals: of an object that is there twice nobody can say whether it is unused.
