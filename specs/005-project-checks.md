# 005 Checking a project

Milestone 5. Built and audited on 2026-12-30. Follows [004](004-checking.md). Rules for code that compiles and may still be wrong, in the editor and on the build server, without drowning anybody in old findings.

**Requirements:** F-RUL-1 to F-RUL-6, F-RUL-8.
**Rules:** `SEM-051`, `SEM-053`, `SEM-055` to `058`, `SEM-066`, `SEM-072`, `SEM-073`, `SEM-080` to `082`, `SEM-100`, `SEM-101`, `FMT-061`, `OBJ-064`, `OBJ-066`, `OBJ-080`.
**Decided before:** [ADR 0006](../docs/decisions/0006-code-rules.md).

## Behaviour

1. **Without a rule file no rule runs** (F-RUL-1). Errors, and code that is never used or reached, belong to the language and stay as they are.
2. **The 14 warnings and hints of milestone 4 become the first rules.** They are then shown only where a rule file exists. `cal.problems.on` goes away; `cal.problems.off` stays for errors and faded code. Hover still shows a placeholder that a translation lost.
3. **One file, `cal-rules.yaml`, in the root of the project** (F-RUL-2). Where it exists, every rule is on unless the file says otherwise. For each rule it can say: off, how serious (`error`, `warning`, `hint`), its options, and for which object types and numbers.
4. **The file also holds what the build server has to know:** where the C/AL files are, which numbers are ours, what is test code, the code page, and whether the workspace is complete. What stands there counts before the settings of VS Code, so that both sides judge alike.
   What the file does not say comes in the editor from the settings of VS Code, which a build server does not see. So the action writes all of it into the file.
5. **A mistake in the file is an error, never a guess:** a rule, option or type that does not exist, or a range that cannot be read. The editor marks the place; the command line ends with *not able to check*. Until it is repaired no rule runs. What the editor knew about the project before, such as the code page and the files, stays meanwhile, or a comma too many would make it read everything again.
6. **An action writes the file** (F-RUL-3) with what is set now and differs from the usual. It does not list the rules: the list of the command and the readme do. It never overwrites one. Since milestone 7 it is the command *Project Settings*, which also [changes the file](007-rule-sets.md#changing-the-file-from-a-list). The settings of VS Code link to it (`cal.problems.off`).
7. **Rules judge only what is ours.** A field with a number of ours in somebody else's table is ours; so is the code in its triggers.
8. **The baseline, `cal-baseline.json`, accepts what is found today** (F-RUL-4). A finding is known by object type and number, function or trigger, rule, and its code without blanks, comments and case; and by how often it occurs there. File and line do not matter. If there are more of one kind than were accepted, the surplus is new.
9. **It never grows by itself.** *Update* removes what was repaired; *accept* adds what is new, and is asked for separately. A build server changes nothing: it says how many entries are no longer needed.
10. **It can come from other files,** such as Microsoft's original objects: then changed standard objects show only what the changes brought. If the same object is there in several versions, the one with the most counts; but nothing is said there about [unused code](006-unused-and-untranslated.md#what-is-not-proven).
11. **The command line** (F-RUL-5), `cal-check`, ends with 0 when nothing new was found, 1 when something was, 2 when it could not check: a mistake in the file, or C/AL that could not be read. It never says *clean* about something it has not read: a `.txt` or `.nav` file in which something stands before the first object, such as the mark of a merge, could not be checked. Neither could a C/AL file that changes or vanishes during the check. Other files that are no C/AL, and links, which are not followed, are named. An option says from which seriousness on it ends with 1; at first from `warning`.
12. **Errors are reported as well,** and can be accepted in the baseline like everything else.
13. **Editor and command line use the same code** (Q-COR-5) and find the same.
14. **The whole project in the editor** (F-RUL-8): a command checks all files, shows what is new among the *Problems*, and offers *update* and *accept*. It shows progress and can be stopped. It reads the saved files of the folder that a build server would check, with the code of `cal-check`, and knows nothing of open documents or settings of the editor: or the baseline would accept what no build finds. An open document shows its own problems, as they are now. The baseline is changed only by the last check that somebody has seen, and only if a second check, made at once, finds the same and could read every file. What `cal.problems.off` hides is counted, because the build server reports it.
    What was found in a file goes when that file changes, and all of it when the rules do. What another file has repaired stays until the next check: the list says what the last check found, as after a compiler has run. That is the one exception from SEM-100.
15. **The index no longer belongs to the server.** It moves, with the search, into a package of its own that knows neither the editor nor its protocol.

## The rule file

```yaml
files:
  - Objects/**/*.cal
numberRanges: [50000..99999]
tests:
  numberRanges: [90000..90999]
  versionTags: [HARTEST]
encoding: cp850
completeWorkspace: false
rules:
  commit-in-loop: off
  filter-as-value: error
  untranslated-name:
    severity: hint
    objectTypes: [Codeunit]
    numberRanges: [50000..59999]
```

- **It is YAML** (owner, 2026-12-31; it was JSON with comments before anything was released), because people read and write it, and comments belong to it. It is read as YAML 1.2, where `off` is a text and no truth value. JSON inside of it still counts. `yaml` reads and changes it, the only package of the core. The baseline stays JSON: only programs write it.
- **`files` says where the C/AL files are,** from the folder of the rule file on, with `/` on every system (asked for by the owner on 2026-12-30). `Objects` is everything in that folder, `Objects/*.cal` only the files directly in it, `Objects/**/*.cal` those of its subfolders too; `?` is one letter. A name with a wildcard at the end means files; with `/` behind it, as in `Objects/*/`, folders. One pattern may stand without brackets. Upper and lower case make no difference, so that Windows and Linux find the same. Without `files` every folder is searched.
  - It decides what the whole language support reads, not only the rules: copies of an object in another folder would make every answer about it uncertain (OBJ-080).
  - Only `.cal`, `.txt` and `.nav` are read, and the last two still have to begin like C/AL (FMT-002). Hidden folders and `node_modules` stay out.
  - A file outside of it that somebody opens is C/AL like any other, but no code rule counts there: the build server would not check it.
  - A pattern that finds nothing is marked, unless a file or folder that cannot be read may be meant, and on the command line it means *not able to check*: a typing error must not make an empty project look clean.
  - Nothing can be left out with a pattern. That can be added when somebody needs it.
- **It may hold comments,** so that it can say why a rule is off. Names and values are those of the settings `cal.*`. A name that stands there twice is a mistake; so is an empty list in a rule, which could mean everything or nothing.
- **A number range of a rule** means what `numberRanges` means: objects, and fields with such a number in any table. Both limits have to fit.
- **None of the rules has an option of its own.** The first that needs one adds it.
- **The editor reads the file as it is saved,** and marks its mistakes then. Names are completed where the YAML extension of Red Hat is installed: it takes our schema, which refuses nothing, so that what is wrong with rules and settings is marked once, by the code that the command line uses. We do not ask for that extension: the list needs nothing.
- **In a workspace of several folders one file counts,** the one in the first folder that has it, because there is one index for all of them. The others are marked. So is a file whose name is spelt with capital letters, or ends with `.yml`: a Linux build server would not find it. In a workspace of several folders `files` speaks only for the folder of the file; the others are read whole, also when they lie inside of it.
- **`cal.problems.off` does not switch off a rule:** the build server would not know (Q-COR-5). A comment with a reason does (FMT-061).

## The baseline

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

- **Object, place, rule, code, and how often.** The place is the function, or section, number and property, such as `fields 5 / onvalidate`; for something declared also its name. The code is what is marked, in small letters, without blanks and comments, and cut after 100 characters: dead code does not become new because its end was changed. Where only a comment is marked, the comment is the code; a translation that lost a placeholder and a text without a value for one are also known by which placeholder it is.
- **One line for each kind of finding,** in a fixed order, so that changes can be reviewed and merged. What a merge doubles is a mistake.
- **It has a version.** A file of another version is refused, never quietly without effect. So is one whose name is spelt with capital letters, like the rule file.
- **It stands beside `cal-rules.yaml`;** without one, in the first folder that has it. It counts for errors also without a rule file.
- **In the editor** what is accepted is not shown in open documents. While the file has a mistake, what it said before stays. If there are more of one kind than accepted, the last ones in the text are new.
- **An object that exists in two files** is one object here: a check of the whole project counts both together, an open document only itself.
- **Limits.** Where the `}` at the end of an object is missing, the error may belong to the next object or to none. In a workspace of several folders a second baseline is not marked.
- **`useless-silencing`** speaks only where everything is settled: not in an object with a syntax error, nor in a function that uses something missing from the project.

## Reports

| For | Form | To know |
| --- | --- | --- |
| people | text, one line each: file, line, rule, message | the default |
| GitHub | annotations in the log | works in every repository, but GitHub shows only a limited number, so errors come first; the full list is in the log |
| GitHub | [SARIF](https://docs.github.com/en/code-security/reference/code-scanning/sarif-files/sarif-support) | private repositories need *GitHub Code Security*. 10 MB packed, 25,000 results, of which 5,000 are shown. `partialFingerprints` tells findings apart |
| GitLab | [Code Quality](https://docs.gitlab.com/ci/testing/code_quality/) | findings with the same fingerprint become one, so repeated ones need different fingerprints; no byte order mark |
| Azure DevOps | [log commands](https://learn.microsoft.com/en-us/azure/devops/pipelines/scripts/logging-commands), and JUnit for the tab *Tests* | log commands know only `error` and `warning`; a hint goes to the log as text |

Paths are relative to the current folder, with `/`, on every system, because the platforms count from the root of the repository; for a project outside of it, relative to the project. A report holds messages and places, no source code beyond the names that a message quotes.

## The container

`cal-check` is delivered as one Linux image and as nothing else (owner, 2026-12-30). It holds the program and Node, no source and no NAV data.

| Platform | What it asks of an image |
| --- | --- |
| [Azure DevOps](https://learn.microsoft.com/en-us/azure/devops/pipelines/process/container-phases) | Bash, glibc (so not Alpine), no `ENTRYPOINT`, a user who may run `groupadd`; Node in the image where the host is Windows. Mac agents run no containers |
| [GitLab](https://docs.gitlab.com/ci/docker/using_docker_images/) | `sh` or `bash`, and `grep`; no entrypoint, or one that can start a shell |
| [GitHub](https://docs.github.com/en/actions/concepts/workflows-and-actions/custom-actions) | container actions run only on Linux |

- So it is built on the Debian image with Node that we use already, without `ENTRYPOINT`: `docker run --rm -v "$PWD:/project" -w /project <image> cal-check`.
- It has a version, and a build names it, so that an update never changes a build by itself.
- Its place is GitHub's registry, as `ghcr.io/retro-nav/cal-check`: the organisation owns it, not a person (owner, 2026-12-31). It is published with each [release](../docs/releasing.md), for x86-64 and ARM, and has the version of the extension. An image there is [private at first](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry); publishing it is a decision of the owner, with the first release.
- A build server with Windows needs Docker that runs Linux containers. Where there is none, the check runs in the editor only.

## Acceptance

| # | Given | Then |
| --- | --- | --- |
| E1 | a project without a rule file; the same with `{}` | no rule fires, and everything else works; every rule fires |
| E2 | a rule switched off, made an error, limited to codeunits, limited to `50000..59999` | exactly that, in the editor and on the command line |
| E3 | an unknown rule, an unknown option, `5000..`, broken YAML | marked at its place in the editor; exit code 2, with file and line |
| E3a | `files` with a folder, with an extension, and one that finds nothing | only those files are read, on every system the same; the last is marked, and exit code 2 |
| E4 | the action, in a project without and with the file | a file without rules that changes nothing about what is found; the old one stays |
| E5 | a baseline; then lines moved, files renamed and split, blanks and case changed | nothing new |
| E6 | a baseline; then the same mistake once more in the same function | one new finding |
| E7 | one accepted finding repaired | the build stays green and says so; *update* removes one entry and adds none |
| E8 | a baseline from original objects, a project with changed ones | only what the changes brought |
| E9 | each of clean, new findings, a mistake in the file, a file that cannot be read | 0, 1, 2, 2 |
| E10 | each report, with letters outside a–z, `%`, line ends and quotes in messages, and two equal findings in one function | valid by the published schema or description; two entries |
| E11 | the pipeline of this repository | runs `cal-check` from its image over `cal-open-library`, and GitHub shows the one error that is known there |
| E12 | 220 real files | the editor's server and the command line find the same, and as much as `corpus-problems` counts |
| E13 | the container on Linux; the same code on Windows and Mac, as the editor uses it | the same report, byte for byte |
| E13a | the image, without network and with the project mounted read-only | checks it and writes its report to the output; nothing in the project changes |
| E14 | 290 MB in 10,000 files, and in one file | checked in under 60 s and 2 GB; in the editor, one key meanwhile 100 ms at p95, and stopped within a second |
| E15 | the new package | depends on neither `vscode` nor `vscode-languageserver`; the server is the same program as before, or every test and measurement of milestones 2 to 4 gives what it gave before |

E14 is a target. Reading and checking 315 MB takes 130 to 170 s of processor time. The editor takes 50 to 88 s, the command line 43 to 95 s, always with other programs running. **The memory does not hold everywhere:** 1.4 GB for 10,000 files on the command line, but up to 2.4 GB for one file, and 3.4 GB in the editor. The generated files have a million findings, and no real project should. Build servers have fewer and slower cores; what the pipeline needs is published, not promised.

## What is not proven

| What | What we do |
| --- | --- |
| how GitLab and Azure DevOps show our reports: we have no project there | test the form against their descriptions; ask somebody who uses them before the release |
| that SARIF arrives in GitHub: this repository was private | annotations are tested for real (E11); SARIF against its schema, and for real when somebody sets it up, now that the repository is public |
| how many annotations GitHub shows | look it up in its documentation, then try it in E11 |

## Not in this milestone

New rules, but for `useless-silencing`: only those that exist are moved, so that configuration and baseline are tested with known results. Unused code and missing translations (milestone 6), rule sets (milestone 7). Rules written by users. Checking only changed files: the baseline answers the same question. Cobertura and Clover: they carry test coverage, not findings.

## Rules without a case

| Rule | Why |
| --- | --- |
| SEM-101 | is measured on real code: `corpus-problems`, `product-warnings` |

## Work order

1. **Move the index and the search** out of the server (E15): *done* (`packages/workspace`; `dependencies.test.ts` guards what it and the core may import). The bundled programs have the same lines as before, so for the user nothing has changed. The checks of the core were not run again: its code is untouched.
2. **Check a whole project in threads,** without configuration, and measure it (E14): *built* (`checking/` and `jobs/` in `packages/workspace/src`; the search for uses shares the work among threads in the same way). In 220 real files the threads find the same as a check of each file alone (`corpus-check`, run a second time with the folders `corpus/public` and `corpus/nav-exports`); none of them is large enough to be shared by several threads, which only a test with a generated file covers. What cannot be read is named; a file that ends its thread takes no other with it (`file-work.test.ts`). An object that exists twice raises no false error. A stop within a second and the keys meanwhile are measured with step 6. The time of E14 depends on what else runs: 36 to 95 s (`speed-check`, `speed-index`).
3. **The rule file:** *built* (E1 to E4; `features/rules/` and `features/reported/` in the core, `session/rule-files.ts` and `handlers/settings.ts` in the server, the schema from `tools/build/rule-schema.ts`). `rules.test.ts` proves what the file says and each mistake, `rule-file.test.ts` the editor through the protocol, `check-files.test.ts` the threads, and `test-vscode` completion, marks and the action in VS Code. E2, E3 and E3a on the command line follow with step 5. Two reviews found faults, corrected with tests: the worst were that a `.txt` could still be opened again in code page 850, and that with several folders the wrong files stayed in the index. Not testable in our containers, which run as an administrator: a folder that nobody may read and that `files` leaves out.
4. **The baseline:** *built* (E5 to E7). Code rules and language checks were separated first (`dependencies.test.ts`). The file is replaced as a whole or not at all (`baseline-file.test.ts`). With it came a 15th rule, `useless-silencing`, the only new one of this milestone: a comment that silences nothing any more hides the next mistake.
5. **The command line, its container and the reports:** *built* (E2, E3, E3a, E8 to E10, E12, E13a; `packages/check`, described in [cal-check](../docs/cal-check.md)). `run.test.ts` proves what it decides, `reports.test.ts` the form of each report, `corpus-editor` that the editor shows in real files what the command line reports (125 files of `cal-open-library`, and once the 95 of `corpus/public` and `corpus/nav-exports` and the 54 of `samples`: no difference), and `check-image` the image. Outside our own numbers only errors are reported (F-WSP-12). What the editor shows faded or struck through is a hint in a report. E13 is proven by the pipeline, and E11 by looking at its run in GitHub (2026-12-30). A SARIF report was checked once against the published schema (2026-12-30): valid.
6. **The whole project in the editor** (F-RUL-8): *built* (`session/project-check.ts` in the server, `check-project.ts` in the client). `project-check.test.ts` proves it through the protocol, also that `cal-check` finds nothing after *accept*, and `test-vscode` the command in VS Code. Measured with `speed-index` while other programs were running (load 7 to 10 on 8 cores): 315 MB read and checked in 50 s, and in one file 59 s; a key meanwhile 17 to 20 ms at p95; stopped after 0.1 s. The generated files have a million findings: with them one key waited 2 to 3 s at the end, when all are compared and sent, and the server took 3.1 GB.
7. The audit: *done*, see the [status](../docs/status.md#audit-of-milestone-5).

Each step is reviewed before the next begins.

## Decided by the owner, on 2026-12-30

| Question | Decision |
| --- | --- |
| Is a rule that comes with an update on at once, where the file does not name it? | yes. The run lists such rules, and a build that must not change uses a fixed version of `cal-check` |
| Names | `cal-rules.yaml`, `cal-baseline.json`, `cal-check` |
| How does a build server get `cal-check`? | as a container image, from the first release on; see [The container](#the-container). No npm package |
