# Editor features: what mature language plugins do, and what C/AL needs

Surveyed December 2026. Sources are the implementations, not marketing pages: Pylance [README](https://github.com/microsoft/pylance-release) and [Pyright](https://github.com/microsoft/pyright) `languageService/`; VS Code's [TypeScript extension](https://github.com/microsoft/vscode/tree/main/extensions/typescript-language-features) `languageFeatures/`; [Intelephense](https://github.com/bmewburn/vscode-intelephense) README and settings (PHP; † = paid); [Roslyn](https://github.com/dotnet/roslyn/tree/main/src/LanguageServer/Protocol/Handler) handlers and [vscode-csharp](https://github.com/dotnet/vscode-csharp) settings; [rust-analyzer](https://rust-analyzer.github.io/book/features.html) features and capabilities. Protocol: [LSP 3.18](https://microsoft.github.io/language-server-protocol/).

The last column is the C/AL decision; IDs are defined in [`specs/product.md`](../../specs/product.md).

## Feature matrix

`●` provided, `○` not found in the source inspected (it may still exist elsewhere).

### Reading and navigating

| Feature | Py | TS/JS | PHP | C# | Rust | C/AL |
| --- | :-: | :-: | :-: | :-: | :-: | --- |
| Syntax colours (TextMate) | ● | ● | ● | ● | ● | **F-HL-1** |
| Semantic colours | ● | ● | ○ | ● | ● | **F-HL-2** |
| Hover | ● | ● | ● | ● | ● | **F-HOV** |
| Go to definition / peek | ● | ● | ● | ● | ● | **F-NAV-1** |
| Go to type definition | ● | ● | ●† | ● | ● | **F-NAV-2**: variable → its table, codeunit, page |
| Go to declaration | ● | ○ | ●† | ○ | ● | same as definition in C/AL |
| Go to implementation | ○ | ● | ●† | ● | ● | **F-NAV-3**: publisher → subscribers |
| Find all references | ● | ● | ● | ● | ● | **F-NAV-4**, including properties and formulas |
| Highlight occurrences, read/write | ● | ● | ● | ● | ● | **F-NAV-5** |
| Highlight related keywords | ○ | ● | ● | ● | ● | **F-NAV-5**: `BEGIN`/`END`, `CASE`, loop and its `BREAK`, exits |
| Outline, breadcrumbs, sticky scroll | ● | ● | ● | ● | ● | **F-NAV-6** |
| Workspace symbols | ● | ● | ● | ● | ● | **F-NAV-7**, by name *or id* |
| Call hierarchy | ● | ● | ○ | ● | ● | **F-NAV-8**, through events |
| Type hierarchy | ○ | ○ | ●† | ● | ○ | not applicable: no inheritance |
| Document links | ○ | ● | ●† | ○ | ○ | **F-NAV-9**: help topics |
| Folding | ○ | ● | ●† | ● | ● | **F-EDT-1** |
| Smart selection | ○ | ● | ●† | ● | ● | **F-EDT-2** |

### Writing

| Feature | Py | TS/JS | PHP | C# | Rust | C/AL |
| --- | :-: | :-: | :-: | :-: | :-: | --- |
| Completion with types and docs | ● | ● | ● | ● | ● | **F-CMP** |
| Auto-import | ● | ● | ● | ● | ● | becomes *declare variable for object* (**F-CMP-6**) |
| Postfix completion | ○ | ○ | ○ | ○ | ● | **F-CMP-8**: `Cust.find` → `IF … THEN REPEAT … UNTIL` |
| Snippets | ● | ● | ● | ● | ● | **F-CMP-7** |
| Signature help | ● | ● | ● | ● | ● | **F-SIG** |
| Inlay hints | ● | ● | ●† | ● | ● | **F-INL**, below |
| Code lens | ● | ● | ●† | ● | ● | **F-LNS** |
| Format document / range | ○ | ● | ● | ● | ● | **F-EDT-4**: code bodies only |
| Format on type, auto-close | ● | ● | ○ | ● | ● | **F-EDT-3** |
| Rename | ● | ● | ●† | ● | ● | **F-REF-1** |
| Linked editing | ○ | ● | ○ | ○ | ○ | no use in C/AL |

### Checking and changing

| Feature | Py | TS/JS | PHP | C# | Rust | C/AL |
| --- | :-: | :-: | :-: | :-: | :-: | --- |
| Syntax errors as you type | ● | ● | ● | ● | ● | **F-DIA-1** |
| Semantic errors | ● | ● | ● | ● | ● | **F-DIA-2** |
| Unused / unreachable (faded) | ● | ● | ● | ● | ● | **F-DIA-3** |
| Deprecated (struck through) | ● | ● | ● | ● | ● | **F-DIA-4**, from `ObsoleteState` |
| Quick fixes | ● | ● | ●† | ● | ● | **F-REF-3** |
| Extract variable / function | ● | ● | ○ | ● | ● | **F-REF-4** |
| Fix all in file | ● | ● | ○ | ● | ● | with quick fixes |
| Inline values while debugging | ○ | ○ | ● | ○ | ○ | no: C/AL debugging is in the NAV client |
| Test explorer | ● | ○ | ○ | ● | ● | list only: tests run in NAV |

Rust-analyzer alone has over 130 small code actions. Breadth there comes late; every one of these plugins got definition, hover, completion and references right first.

## Inlay hints in full

| Hint | Py | TS/JS | PHP | C# | Rust |
| --- | :-: | :-: | :-: | :-: | :-: |
| Parameter names at calls | ● | ● | ● | ● | ● |
| … suppressed when the argument already says it | ○ | ● | ○ | ● | ● |
| Inferred variable type | ● | ● | ○ | ● | ● |
| Return type | ● | ● | ● | ○ | ● |
| Inferred parameter type | ○ | ● | ● | ● | ● |
| Enum / discriminant value | ○ | ● | ○ | ○ | ● |
| Closing brace label | ○ | ○ | ○ | ○ | ● |
| Method-chain types | ○ | ○ | ○ | ○ | ● |
| Ownership, lifetime, drop, adjustment | ○ | ○ | ○ | ○ | ● |

Most of these show *inferred types*, which C/AL does not have: every variable is declared. What C/AL hides is different: **numbers standing for names, and behaviour depending on context.** So C/AL hints are designed from the language:

| ID | Hint | Example | Why |
| --- | --- | --- | --- |
| **F-INL-1** | object name behind an id | `Cust@1000 : Record 18`‹Customer› · `SourceTable=Table36`‹Sales Header› | exports contain ids only: the greatest readability gain available |
| **F-INL-2** | parameter names | `ItemJnl.Post(`‹Preview:›`TRUE,`‹Lines:›`5)` | off by default; for literals only, or for all |
| **F-INL-3** | option ordinal | `Status::Released`‹1› | needed for filters, SQL and web services |
| **F-INL-4** | text constant content | `ERROR(Text001`‹%1 is blocked›`)` | names like `Text001` carry no meaning |
| **F-INL-5** | what a `WITH` name binds to | `Name`‹Rec› | off by default; answers "whose field is this?" |
| **F-INL-6** | temporary record | `Buffer.INSERT`‹temporary› | database write or not? off by default |
| **F-INL-7** | end of a long block | `END;`‹CASE Type› | as rust-analyzer, from 25 lines |
| **F-INL-8** | interpreted date | `311218D`‹2018-12-31› | only when the order is known (LEX-027) |

## Other C/AL-specific needs

No surveyed plugin has these, because no surveyed language has the problem.

1. **Event links** (DCL-046): publisher ↔ subscriber, on every navigation feature.
2. **FlowField awareness**: hover shows the formula in words; hint when read without `CALCFIELDS`.
3. **Implicit `Rec` and `WITH`**: hover must say what a bare name resolved to, and why.
4. **Two languages in one file**: properties with their own small grammars (chapter 08), code inside property values, RDL inside reports.
5. **Edits must re-import**: `@` numbers, encoding and layout survive (FMT-060).
6. **Large, flat workspaces**: a full NAV export is thousands of files, single ones of several megabytes, with no build file or dependency graph.
7. **Incomplete workspaces**: missing objects are normal (OBJ-081).

## Prior art for C/AL

| Extension | State | Lesson |
| --- | --- | --- |
| [vscode-c-al](https://github.com/zodiacfireworks/vscode-c-al) | about 20,000 installs, last updated 2017 | grammar and snippets only: demand exists and is unserved |
| [C-AL-Language](https://github.com/klauskaan/C-AL-Language) (MIT) | active in 2026, TypeScript, tests, own parser | closest to our goal. Its expression parser uses C-like precedence for `AND`/`OR` against comparisons, contrary to EXP-001. We take no code |
| C/AL Workbench, G.Nexus C/AL Tools, NAV Dev Assistant | new or small, 2026 | several people started this year: the need is current |

The gap is not a lack of features. It is a lack of a documented, verified language model beneath them.
