# Engineering lessons

What has gone wrong in practice when building language tools for full NAV exports (9,000 to 14,500 files). The figures come from another implementation in another language: use them for proportions, not as targets. Ours are in [`product.md`](../../specs/product.md#quality-requirements).

## Speed

| Lesson | What was seen | For us |
| --- | --- | --- |
| Re-reading the whole file on each key is the main cost | about 70–90% of a 0.2–0.5 s keystroke, in a codeunit of over 7,000 lines | keep tokens of unchanged lines. A line may be reused only if no text or comment is open at its start *and* end |
| Function bodies are rarely needed | 56 ms per keystroke to parse all of them | parse a body when somebody asks about it |
| Answer only what is visible | about 1,600 hints computed to show 36: 0.9 s, ahead of the completion the user waited for | hints and lenses take the range as input, not as a filter afterwards |
| One changed file is not a changed project | 3.2 s to re-scan the tree after a save, against 22 ms for reading that one file | the watcher says which file; list the folder again only when files appear or disappear |
| Look relations up from the other side | 1.7 s to draw the lenses of a codeunit with 178 events | build *publisher → subscribers* once |
| More workers are not faster | 16 workers: 99 s before the first result, for 35 s of work | few workers, reused; none for a handful of files |
| Do not send the index to every worker | moving 24 MB cost more than the parsing it saved | workers return facts; joining happens in one place |
| Two passes are unavoidable | `TableRelation=Bin.Code` cannot be resolved before table `Bin` has been read | first pass collects names, second resolves only what was left open |

## Behaviour while the index is cold

- Colours, folding, outline and local hints need no index. They must never wait for it.
- Navigation and references wait briefly, then answer with what is known **and say it is incomplete**. "No references" and "not ready yet" look the same otherwise.
- A failed index build must be visible, and must not stop the features that work without it.
- Save progress during a long build: users reload the window.
- Show phase, count and current file. A long build without numbers looks like a crash. Announce each phase when it starts, not after its first files.
- When the index is ready, ask the editor to refresh colours, hints and lenses, once.

## Correctness of caches

- The key of a cache contains the version of the program and of the format. An unreadable cache is an empty one, never an error.
- Keep it outside the workspace, or somebody will commit it.
- One code path for each answer: the number in a lens, the list behind it and the report must come from the same function. Two implementations drifted apart three times.
- Results for an older version of a text are dropped, not shown. A cancelled check gives nothing, not half a list.
- A buffer removed from a cache may still be in use by a running request.
- Unsaved text wins over the file on disk, everywhere.

## Editor integration

| Lesson | Consequence |
| --- | --- |
| Themes switch semantic colours off by default | turn them on for this language only, or users see a nearly grey file |
| Another extension may own `.cal` | then nothing works and nothing is reported. Detect it, name it, and offer the choice once |
| The word pattern decides what can be clicked | it must include quoted names and plain numbers, or `Record 18` is a link only on `Record` |
| Registering a folding provider removes folding by indentation | cover everything, including report layouts |
| Quick fixes insert text | use the file's line ending and indentation, and only where a comment is allowed (FMT-062) |
| Files are deleted by people *and* by Git | warn only about deletions made in the editor; a branch switch is not a mistake |
| An editor deletes a folder and reports only the folder | ask the index what was in it before rebuilding |
| Users open a subfolder, or a folder above several projects | use the nearest configuration upwards; leave nested projects to themselves |
| Paths and names are case-insensitive on the developer's machine, not in CI | match extensions without case; warn when a pattern finds nothing |
| Users say "it does nothing" | one command that collects versions, owner of the file type, theme setting, index state and counts, ready to paste, without source code |

## Trust

- Unknown means silent. Most false alarms came from judging something whose type or table was not known.
- A finding must be measured on compiled code before it is switched on. One wrong reading of translator's notes produced more than half of about 1,500 warnings.
- Two checks must never demand opposite edits.
- An automatic fix is offered only when it is certain from the code alone, and is tested by applying it: the finding must be gone and no new one appear.
- Let users silence a finding in the code, with a reason. The comment goes on the first line of the body, because nothing above a function survives import (FMT-061).

## Blind spots

A tool can have over a thousand passing tests and still miss basic language features, because its tests come from the bugs somebody noticed. Running over all of CRONUS shows what nobody noticed:

| Blind spot found this way | Effect |
| --- | --- |
| sets (`IN […]`) not parsed | over a thousand conditions and assignments without any meaning. A field used only there was reported as unused |
| `WITH` not used for resolving names | uses booked on the wrong table |
| `CurrReport.BREAK`, `FOREACH` not understood | silent gaps |
| precedence taken from other languages | right in nearly all code, because developers add brackets; wrong where it matters |
| advice based on a belief about the platform | an automatic fix that removes needed behaviour |

So:

1. **Count what was not understood** and publish the number. A parser that skips silently hides its gaps; ours must give a node of type *not understood*, and that count must be 0 on CRONUS.
2. **Test with code nobody chose**, not only with examples.
3. **A gap in the parser is a gap in every feature.** Before trusting "unused", check that everything in the file was understood; if not, say *unknown*.
4. **A fix needs stronger proof than a warning.** It must come from the help or from CRONUS, never from a belief.
