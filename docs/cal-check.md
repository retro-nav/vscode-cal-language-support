# cal-check: checking C/AL on a build server

For those who set up a build. `cal-check` finds what the VS Code extension shows, without an editor. It reads the C/AL exports in your repository, and needs no NAV, no database and no network.

The image is `ghcr.io/retro-nav/cal-check`. In a build, name a version too, such as `ghcr.io/retro-nav/cal-check:2026.1231.1542`, so that an update never changes the build by itself. The set-ups for GitLab and Azure DevOps follow their documentation and have not been tried there.

## Start

1. Run **C/AL: Project Settings…** in VS Code. It writes `cal-rules.yaml` into the root of the project, and shows in a list what can be set: where the C/AL files are, which numbers are yours, the code page, and every rule. What you choose is saved in the file, and `cal-check` reads the same file, so commit it. Without this file only errors are reported.
2. Accept what the project has today, so that only new findings count, and commit `cal-baseline.json`, [the baseline](#the-baseline):

   ```
   docker run --rm -v "$PWD:/project" ghcr.io/retro-nav/cal-check cal-check --accept
   ```

3. Let the build run `cal-check` without options that change anything.

## The baseline

`cal-baseline.json` is the list of findings that your project accepts. With old code there may be thousands; nobody repairs them all at once. What is in the list fails no build and is not marked in the editor, so what you do see is new. It stands beside `cal-rules.yaml` and belongs in Git.

**Create it** once, after you have chosen the rules in `cal-rules.yaml`: a rule that is off needs no accepted findings, and without that file only errors are found. Look through the findings first.

- In VS Code: run **C/AL: Check the Whole Project**, then choose *Accept What Is New* in the message.
- Or on the command line: `cal-check --accept`, as above.

**Maintain it:**

| When | Do |
| --- | --- |
| a change brings a new finding | repair it. Accept it only if it is meant to stay; for a single line, [a comment in the code](features.md#code-rules-and-project-settings) says why |
| old findings were repaired | *Remove What Is Repaired* in VS Code, or `cal-check --update`. Otherwise the same mistake could come back unnoticed. The check says how many there are |
| you switch a rule on, or a new version brings new rules | check, look through what is new, then accept the rest |
| you import a newer version of Microsoft's objects | `cal-check --accept --from <folder>` with the original objects: then only what your own changes brought is new |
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

## How it ends

| Code | Means |
| :-: | --- |
| 0 | nothing new that is as serious as `--fail-on` says |
| 1 | something new that is |
| 2 | not able to check: a mistake in `cal-rules.yaml`, `cal-baseline.json` or the options, a file that cannot be read or has something before its first object, such as the mark of a merge, a C/AL file that changed or vanished during the check, or no C/AL files at all |

## Options

`cal-check [folder] [options]`; without a folder it checks the current one.

| Option | Does |
| --- | --- |
| `--format <name>[=<file>]` | writes a report: `text` (the default), `github`, `sarif`, `gitlab`, `azure` or `junit`. Without a file it goes to the output. It may stand several times |
| `--fail-on <severity>` | `error`, `warning` (the default), `hint` or `never` |
| `--update` | removes from the baseline what is not found any more |
| `--accept` | adds to the baseline what is new |
| `--accept --from <folder>` | the same for the files of another folder: with Microsoft's original objects, only what your changes brought is new |

- Other `.txt` and `.nav` files that are no C/AL are named and left out. So are links, which are not followed.
- Paths in a report begin at the current folder, so start it in the root of the repository, and name the project's folder if that is another one.
- Findings in objects outside your `numberRanges` are left out, except errors.
- What the editor shows faded or struck through, such as unused variables, is a hint in a report.
- *Unused* means that nothing in the project uses it. Web services, job queues, layouts in the database and extensions are not seen, so these findings are hints at first. If one file cannot be read, nothing is called unused.
- With `--accept --from`, use a folder with one version of the originals: of an object that is there twice nobody can say whether it is unused.

## GitHub Actions

```yaml
- run: docker run --rm -v "$PWD:/project:ro" ghcr.io/retro-nav/cal-check cal-check --format github
```

Findings appear as annotations. For *code scanning* write `--format sarif=cal.sarif` and upload the file with `github/codeql-action/upload-sarif`; private repositories need *GitHub Code Security* for it. The project must then be mounted without `:ro`.

## GitLab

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

This needs an agent that runs Linux containers.
