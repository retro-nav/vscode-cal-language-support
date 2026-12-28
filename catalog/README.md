# Language catalogs

Machine-readable facts about the C/AL platform, for completion, hover, signature help and type checking. **Generated: do not edit.**

| File | Items | Contents |
| --- | ---: | --- |
| `functions.json` | 602 | name, form, owner types, signatures, documentation link |
| `properties.json` | 264 | name, meaning in our own words, where it applies, allowed values where known |
| `elements.json` | 47 | properties and triggers that exports write on each kind of object and entry |
| `property-matrix.json` | 57 | properties allowed on each object, control, field type and key |
| `triggers.json` | 48 | triggers with parameters and return type |
| `trigger-events.json` | 23 | platform-published table and page events with signatures |
| `types.json` | 38 | documented data types |
| `option-types.json` | 14 | platform option types and their members, in ordinal order |
| `system-tables.json` | 104 | system and virtual tables with fields, types, options and primary key |
| `images.json` | 991 | values for the `Image` property |
| `menusuite-levels.json` | 25 | what a MenuSuite's id means |
| `reserved-words.json` | 670 | Microsoft's reserved word list with categories |

## Function entries

```json
{"name":"FINDSET","form":"method","owners":["Record"],"signatures":[{"params":[{"name":"ForUpdate","type":"Boolean","optional":true},{"name":"UpdateKey","type":"Boolean","optional":true}],"returns":{"type":"Boolean","optional":true}}],"docs":"…"}
```

- `form`: `global` (`STRLEN(x)`), `method` (`Rec.FIND`), `static` (`PAGE.RUN(21)`).
- `returns.optional`: the caller may ignore the result, which can change behaviour (EXP-023).
- `type: "Field"`: a field name resolved in the receiver (EXP-030). `"SameAsField"`: the type of that field.
- `byRef`, `repeats`: passed by reference; may be repeated. A missing `type` means the help does not state one.
- `evidence` instead of `docs`: the help has no topic for it.
- `description`: what it does, in our own words (`tools/catalog/descriptions.json`; of properties `property-descriptions.json`). `stops: true`: without its result being used, a failure stops the code (EXP-023).
- `undocumented: true`: known to C/SIDE but absent from the help. Recognise it in code; do not suggest it, since some only worked in the old client.

## Provenance

`tools/catalog/fetch.ts` downloads the topics listed in `sources.json` from Microsoft's NAV 2018 help into `.cache/`, which is never committed. `build.ts` extracts facts only: names, syntax, types, applicability, values. Descriptions are not copied, because the archived help carries no open licence we could find; entries link to the topic instead. `descriptions.json` and `property-descriptions.json` are written by us.

`product.json` comes from NAV 2018 itself ([how](../tools/product/README.md)). It fills gaps, and checks every signature by argument count: this corrected eight functions, for example `SID`, whose argument is optional.

`overrides.json` corrects known faults in the help. `supplement.json` adds functions that real code uses but the help omits; each entry states its evidence. The build fails on anything it cannot interpret.

```
docker compose --profile tools run --rm catalog-fetch   # network, slow, polite
docker compose --profile tools run --rm catalog-build   # offline
```

## Known gaps

- `byRef` is incomplete: the help rarely states it for built-ins.
- `property-matrix.json` has the names of C/SIDE's property window; `elements.json` has those of exports, which can differ: `CaptionML` and never `Caption`, `ExtendedDatatype`. `tools/catalog/exported.json` says how, and `corpus-completion` compares it with real files.
- Types of parameters are unknown for `undocumented` functions.
