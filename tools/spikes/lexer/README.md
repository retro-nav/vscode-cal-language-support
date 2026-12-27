# Spike: lexer speed, TypeScript against Rust

Throwaway code behind [ADR 0001](../../../docs/decisions/0001-implementation-language.md). Not a starting point for the product: it ignores nested comments, property grammars and errors.

Both programs do the same work: read every file, tokenise with a context-aware lexer, collect procedure names. They must report **identical token and symbol counts**, otherwise the comparison is void.

Input: [cal-open-library](https://github.com/microsoft/cal-open-library) objects repeated to 300 MB in 28,875 files, and one 3.5 MB file.

```
node lex.ts <dir> <workers> <bigfile>
rustc -C opt-level=3 lex.rs && ./lex <dir> <threads> <bigfile>
```

Results of three runs (Docker, 8 cores, arm64, other containers active; Node 22.24, Rust 1.100):

| | TypeScript | Rust |
| --- | ---: | ---: |
| tokens / symbols | 41,373,486 / 473,088 | 41,373,486 / 473,088 |
| 300 MB, one thread | 2.7–3.2 s | 0.8–1.3 s |
| 300 MB, four threads | 2.5–2.6 s | 0.5–0.7 s |
| 3.5 MB file, median | 17–19 ms | 6 ms |
| peak memory | about 500 MB | about 55 MB |
