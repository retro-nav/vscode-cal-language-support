# Specs

How requirements become tested behaviour.

- [`product.md`](product.md): every requirement with an ID, priority and milestone.
- `NNN-name.md`: a detailed spec, written only for the milestone that is next. Built: [`001-syntax.md`](001-syntax.md), [`002-meaning.md`](002-meaning.md), [`003-writing.md`](003-writing.md), [`004-checking.md`](004-checking.md), [`005-project-checks.md`](005-project-checks.md), [`006-unused-and-untranslated.md`](006-unused-and-untranslated.md). Being built: [`007-rule-sets.md`](007-rule-sets.md).

## IDs

| Prefix | Meaning | Defined in |
| --- | --- | --- |
| `FMT LEX TYP EXP STM DCL OBJ PRP RES SEM` | language rule | `docs/language/` |
| `OQ` | open question | `docs/language/open-questions.md` |
| `F-…` | feature | `product.md` |
| `Q-…` | quality requirement | `product.md` |

IDs are permanent. A dropped requirement is marked *dropped*, not deleted or reused.

## Conformance cases

The list of cases to build, with the reason for each: [`conformance/README.md`](../conformance/README.md).

A case is data, so it outlives any implementation language:

```
conformance/<PREFIX>/<rule>-<short-name>/
  input.txt        C/AL source, minimal, written by us
  expected.json    tree, symbols, resolution or diagnostics
```

- The directory name starts with the rule ID: `EXP-001-and-binds-tighter-than-equals`.
- One case shows one rule. Both the correct form and the likely misreading get a case.
- Rules that depend on an open question carry `"assumes": "OQ-06"`, so settling it finds them all.
- The checker reports rules without cases; a milestone lists the rules it must cover.

## Definition of done

1. The requirement's acceptance criteria pass as automated tests.
2. Every language rule it relies on has a conformance case.
3. No false errors on the reference corpus (Q-COR-1).
4. Performance budgets hold (Q-PER).
5. The user-facing feature list says what is new, with a C/AL example.
