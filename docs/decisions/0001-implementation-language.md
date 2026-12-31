# ADR 0001: Implementation language

**Status:** accepted, 2026-12-26

## Decision

Write everything in **TypeScript**: language core, LSP server and VS Code client. One toolchain, one universal `.vsix`, no bundled runtime.

- Compiler TypeScript 7 (`strict`, erasable syntax only), bundler esbuild, tests Vitest, lint and format Biome.
- `vscode-languageserver` / `vscode-languageclient` for LSP 3.18.
- **No parser framework.** A hand-written, error-tolerant lexer and recursive-descent parser.
- The core depends on neither VS Code, nor LSP, nor Node, so it can also run in a browser, a CLI, or be replaced by a native one.

```
packages/
  core/     text → tokens → tree → symbols → answers   (pure)
  server/   LSP, workspace, files, cache               (Node)
  client/   VS Code extension                          (thin)
```

Inside `core/src` each folder uses only folders above it, never one below:

| Folder | Holds |
| --- | --- |
| `text/` | characters, lines, ranges |
| `syntax/` | tokens, the lexer, the nodes of the tree |
| `parser/` | the grammar of objects, properties and code |
| `document/` | a text with its tree, edits, and questions about places |
| `declarations/` | what an object declares |
| `files/` | encodings, and large files |
| `platform/` | what NAV itself offers, from `catalog/` |
| `meaning/` | which declaration a name means: `binding/`, `scopes/`; and the types of expressions: `typing/` |
| `features/` | answers for the editor, one folder per subject |

`workspace/src` holds what a program without an editor needs as well: `files/`, `threads/`, `reading/` (in threads), `index/`, `jobs/` (work on many files in threads), `search/` (uses), `project/`, `checking/`. It knows the core and Node, but no editor.

`server/src` in the same way: `session/`, `search/`, `completion/`, `hover/`, `handlers/` (one module per group of requests).

- `session/workbench.ts` has what every part of the server works with: open documents, settings, the files of the project, the index. No part knows the session: it knows the workbench, and is given any other part that it needs. `session/session.ts` puts them together and says what happens in several of them when something changes.
- `protocol.ts` names each of our own messages with the types of its question and answer. The client imports these types, and nothing else, from the server.

`packages/workspace/test/dependencies.test.ts` proves the order of the folders in the core, which package may use which, and that no modules import each other in a circle.

## What the choice must satisfy

1. Install from one file on Windows, macOS and Linux, x64 and arm64, also offline. NAV shops run locked-down Windows machines.
2. Feel instant while typing in objects of several megabytes.
3. Index a full NAV database export in seconds.
4. Be maintainable by NAV developers and by AI agents, over years.

## Options

| | TypeScript | Rust | Go | C# | Python |
| --- | --- | --- | --- | --- | --- |
| Runtime on the user's machine | already in VS Code | none | none | .NET, or ~70 MB self-contained | must be bundled |
| Packages to build | **1** | 6+, per platform | 6+ | 6+ | 6+ |
| Unsigned binaries blocked by IT | no | likely | likely | likely | likely |
| Raw speed (measured below) | 1× | ~3× | between | between | far slower |
| Works in vscode.dev | yes | via WASM | poorly | no | no |
| LSP library | reference implementation | good | fair | good | good |
| Same language as the client | yes | no | no | no | no |

Package sizes and the Go, C# and Python columns are judgement, not measurement.

## Measurement

The real question is whether TypeScript is fast enough, not whether it is fastest. We built the same lexer in TypeScript and Rust ([spike](../../tools/spikes/lexer/README.md)); both found the same 41,373,486 tokens.

| | TypeScript | Rust | Budget |
| --- | ---: | ---: | ---: |
| Tokenise 300 MB, 28,875 files, one thread | ~3 s | ~1 s | 15 s for the full index |
| Re-tokenise a 3.5 MB object | 18 ms | 6 ms | 50 ms per keystroke |

Rust is about three times faster and uses far less memory. TypeScript is still inside the budget *before* any incremental work, and incremental re-lexing removes most of the per-keystroke cost.

**Limits of this evidence:** it covers lexing and a symbol scan. Parsing, binding and references cost more and are not measured. The input is repeated small files. Four Node workers gave almost no gain, so parallelism must not be assumed.

## The counter-argument

TypeScript itself moved to Go in version 7 for a [reported 8–12× gain](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/), and Python tools are moving to Rust. That is a real signal, but their problem is different: whole-program structural type inference over huge dependency graphs. C/AL has declared types, no generics, no inference and no imports; the dominant costs are reading and scanning text, which we measured.

## Why not a parser generator or Tree-sitter

C/AL needs context the generators handle badly: `{` is structure or comment depending on section; property values switch grammar by property name; type words are identifiers by position; columns are space-padded. Tree-sitter also adds a native or WASM dependency and gives trees without the error messages we want.

## Revisit when

- the full index exceeds 15 s, or a keystroke exceeds 50 ms, on a real export after profiling; or
- memory for a full export exceeds 1.5 GB.

Then replace `packages/core` with Rust compiled to WASM behind the same interface. The conformance suite is language-neutral data, so it carries over unchanged.
