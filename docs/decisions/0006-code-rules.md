# ADR 0006: Code rules are a layer of their own

**Status:** accepted by the owner on 2026-12-29; the points under *Open* are settled in the [spec of milestone 5](../../specs/005-project-checks.md). The owner changed the order of the milestones on 2026-12-30.

## Decision

The language support needs no rules and contains none. Rules about mistakes, style and design are an optional layer on top of it, in the same extension, switched on by one file in the project.

| Layer | Contains | Without configuration |
| --- | --- | --- |
| Language support | what C/SIDE refuses to compile, and code that is never used or reached | on |
| Rules | everything that compiles and may still be wrong, slow or hard to read | not loaded |

- **Where the line is:** whether it compiles. So the warnings and hints of milestone 4, such as a placeholder without a value (SEM-057), become rules in milestone 5. Until then they stay as they are, and no more are added.
- **Configuration:** one file in the repository, read by the editor and by the build server, so that both say the same. It says which rules are on, how serious they are, their options, and for which object types and number ranges they hold. Where the file exists, every rule is on unless it says otherwise. A name that it does not know is an error.
- **Switching on:** an action in the extension, linked from its settings page, writes the file with what differs from the usual. There is no second switch in the settings of VS Code: the build server would not see it.
- **One codebase, two products** (owner, 2026-12-30): the extension, and `cal-check` for build servers. No second extension: it would have to read every file again, or use the inner structure of the first.
- **Families** (owner, 2026-12-30): from milestone 7 on, rules are switched by family as well as one by one; no levels. A family is named after its source, `source:family`:

  | Source | Families | After |
  | --- | --- | --- |
  | `ms` | `design`, `readability`, `localizability`, `ui` | [CodeCop](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/developer/analyzers/codecop), [UICop](https://learn.microsoft.com/en-us/dynamics365/business-central/dev-itpro/developer/analyzers/uicop) and Microsoft's C/AL guidelines, kept in the [archive of NAV patterns](https://alguidelines.dev/docs/) |
  | `alcops` | `application`, `linter`, `platform`, `formatting`, `documentation`, `tests` | [ALCops](https://alcops.dev/docs/analyzers/), successor of LinterCop |
  | `cal` | `transactions`, `translations`, `unused` | our own, or sorted by what goes wrong |

  A rule belongs to one family; where several sources have it, to that of Microsoft. Its own code has no prefix and stays, also when others renumber, as [LinterCop did](https://alcops.dev/docs/lintercop-migration/). Its description names every original ID. The prefix says where the idea is from, not that it behaves the same.
- **Certainty:** a rule may express taste, but the facts under it have to be certain (SEM-100).
- **Baseline:** accepts what is found today. A finding is known by its object, function, rule and normalised code, and by how often it occurs there; never by file or line. An update only removes what was repaired; adding is a separate, deliberate step. It can be made from Microsoft's original objects, so that a changed standard object shows only the changes.
- **Build server:** a program on the command line, with the same rules and index as the editor, delivered as a container image (owner, 2026-12-30; no npm package). First reports: text, SARIF and annotations for GitHub, Code Quality for GitLab, log commands and JUnit test results for Azure DevOps. Cobertura and Clover are formats for test coverage and cannot carry findings.
- **Sources:** ideas from Microsoft's CodeCop and C/AL guidelines, ALCops and others are named with their original ID. Code, texts and tests are ours ([ADR 0004](0004-provenance.md)).
- **Not now:** rules written by users. They would turn our internal structure into a public interface.

## Order

| Milestone | Work |
| --- | --- |
| 5 | moves the index of the workspace out of the server; configuration, ranges, baseline, command line, reports; the existing checks as the first rules |
| 6 | unused code and missing translations, as rules: they need the same ranges, baseline and reports |
| 7 | selected rules from the sources above, each counted on CRONUS: first failures at run time, locking and speed; style last |

The first release comes after milestone 7.

## Why

- Taste mixed with errors costs trust: whoever sees one wrong error stops reading the others.
- Rules built before configuration and baseline would all have to be changed again.
- Lines and files change with every export from C/SIDE; the object and its functions stay.

## Open

- Whether findings in own fields of Microsoft's tables count as inside a number range. They probably should.
- The names of the rules.
- Settled on 2026-12-30: the families of `cal`, and that [CompanialCop](https://github.com/Companial/CompanialCop) is no source ([spec of milestone 7](../../specs/007-rule-sets.md#decided-by-the-owner)).
