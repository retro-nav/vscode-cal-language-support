# 01 Source format

*Came here from a message in VS Code? [Which errors there are, and how to switch one off](../features.md#errors).*

C/AL source lives in the NAV database. Text files are *exports* of it, so the layout is machine-written, and an edited file must still import into C/SIDE.

## Files

- **FMT-001** `[MS]` A file holds one or more objects, one after another. ([Working with Application Objects as Text Files](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/working-with-application-objects-as-text-files))
- **FMT-002** `[CORPUS]` Extensions are `.txt`, `.TXT` and by team convention `.cal`; compare them case-insensitively. We accept `.nav` as well, by the owner's decision. `.txt` and `.nav` are not ours by default: claim them only when the first non-blank line matches FMT-010.
- **FMT-003** `[PRODUCT]` Encoding is not declared in the file. The exports Microsoft ships with NAV 2018 are code page 850 (`Almacén` with `é` as `0x82`). `[OPEN]` [OQ-01](open-questions.md) Other machines use their own OEM code page (437, 775, 852, 866 …), and some toolchains re-save as UTF-8 or Windows-1252. A file must be decoded, edited and saved **in its original encoding** or captions are corrupted.
- **FMT-004** `[CORPUS]` Line endings are CRLF from C/SIDE and LF after some Git setups. Preserve what is there.
- **FMT-005** Only CR LF, LF and CR end a line. Text can contain other control characters (`0x1C` occurs in MenuSuites) that some string libraries treat as line breaks; that shifts every later line number.

## Objects

- **FMT-010** `[CORPUS]` An object is a header at column 1, then `{` and `}` alone at column 1.

```
OBJECT <Type> <ID> <Name>
{
  OBJECT-PROPERTIES
  {
    Date=24-12-17;
    Time=12:00:00;
    Version List=NAVW111.00;
  }
  PROPERTIES
  {
  }
  ...
}
```

- **FMT-011** `[MS]` `<Type>` is `Table`, `Page`, `Report`, `Codeunit`, `Query`, `XMLport` or `MenuSuite`. `<ID>` is 1 to 999,999,999. `<Name>` runs to the end of the line, unquoted, at most 30 characters. ([limits](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/object-specifications-and-limitations))
- **FMT-012** A header may be bracketed when the name needs it: `OBJECT [Table 50000 Name ]`. Remove only a pair that wraps the whole header: `OBJECT Report 50000 Import [Discount %]` has brackets in its name.
- **FMT-013** `Form` and `Dataport` headers occur in old files. Index the header; skip the body.
- **FMT-014** `[CORPUS]` `Date` and `Time` follow the exporting machine's regional format and may be empty (`Date=;`). `Version List` is a comma-separated tag list. `Modified=Yes` appears on modified objects (from practice).

## Sections

- **FMT-020** `[CORPUS]` (Report, Query and MenuSuite order: from practice) A section is an upper-case name alone on a line at indent 2, then a `{ … }` block at the same indent. `REQUESTPAGE` contains `PROPERTIES` and `CONTROLS` nested one level deeper.

| Object | Sections, in order |
| --- | --- |
| Table | `OBJECT-PROPERTIES` `PROPERTIES` `FIELDS` `KEYS` `FIELDGROUPS` `CODE` |
| Page | `OBJECT-PROPERTIES` `PROPERTIES` `CONTROLS` `CODE` |
| Report | `OBJECT-PROPERTIES` `PROPERTIES` `DATASET` `REQUESTPAGE` `LABELS` `CODE` `RDLDATA` [`WORDLAYOUT`] |
| Codeunit | `OBJECT-PROPERTIES` `PROPERTIES` `CODE` |
| Query | `OBJECT-PROPERTIES` `PROPERTIES` `ELEMENTS` `CODE` |
| XMLport | `OBJECT-PROPERTIES` `PROPERTIES` `ELEMENTS` `EVENTS` `REQUESTPAGE` `CODE` |
| MenuSuite | `OBJECT-PROPERTIES` `PROPERTIES` `MENUNODES` |

- **FMT-021** `[CORPUS]` **Braces are structure outside code and comments inside code.** `{` must never be lexed without knowing the section. This is the most common way to get C/AL wrong.
- **FMT-022** `RDLDATA` is embedded XML ending at a line `END_OF_RDLDATA`; `WORDLAYOUT` is encoded binary ending at `END_OF_WORDLAYOUT`. Neither contains C/AL. They can be most of a report's size: skip to the terminator without tokenising.
- **FMT-023** Unknown sections are kept as opaque blocks, never an error.

## Property lists

- **FMT-030** `[CORPUS]` `Name=Value;`. Names may contain spaces and slashes (`Version List`, `Format/Evaluate`) and are case-insensitive. In an entry the last property has no `;` before the closing `}`.
- **FMT-031** `[CORPUS]` A value containing `;` is wrapped in `[ … ]` and may span lines: `CaptionML=[ENU=Name;DEU=Name];`. With one language the brackets are absent, so the value has its own `=`: `CaptionML=ENU=Name;`. Split on the **first** `=` only.
- **FMT-032** `[CORPUS]` A trigger is a property whose value is code: `OnRun=VAR … BEGIN … END;` followed by a blank line. The body is C/AL, so `;`, `=` and `{ }` inside it have their code meaning. It ends at the `END` matching its `BEGIN`, **not** at the first blank line: bodies contain blank lines.
- **FMT-033** `[CORPUS]` XMLport triggers carry a direction: `Import::OnAfterInsertRecord=`, `Export::OnBeforePassField=`.
- **FMT-034** `[CORPUS]` `ActionList=ACTIONS { … }` nests an entry section inside a page's `PROPERTIES`, or inside a control entry.
- **FMT-035** `[CORPUS]` A property value can contain anything a caption can, including apostrophes and words that look like keywords. Do not lex caption-like values as code (see [PRP-001](08-property-values.md)).

## Entries

- **FMT-040** `[CORPUS]` An entry is `{ col ;col ;… ;properties }`. Columns are positional and space-padded; padding is not significant, and trimmed values are the data. A long column pushes the next one to the right. The name in `FIELDS` is filled up to 20 characters, the list of fields in `KEYS` and `FIELDGROUPS` to 40, and one blank more stands before the `}` that ends an entry.
- **FMT-041** `[CORPUS]` Names in columns are **unquoted**, even when code must quote them: column `Data Exch. No.`, code `"Data Exch. No."`.

| Section | Columns |
| --- | --- |
| `FIELDS` | field no. ; enabled (blank = yes) ; name ; type ; properties |
| `KEYS` | enabled (blank = yes) ; comma-separated field list ; properties |
| `FIELDGROUPS` | id ; name ; comma-separated field list (from practice) |
| `CONTROLS` | id ; indent ; `Container` `Group` `Field` `Part` ; properties |
| `ACTIONS` | id ; indent ; `ActionContainer` `ActionGroup` `Action` `Separator` ; properties |
| `DATASET` | id ; indent ; `DataItem` `Column` ; name ; properties (from practice) |
| `LABELS` | id ; name ; properties (from practice) |
| `ELEMENTS` (XMLport) | `[{GUID}]` ; indent ; node name ; `Element` `Attribute` ; `Text` `Table` `Field` ; properties |
| `ELEMENTS` (Query) | id ; indent ; `DataItem` `Column` `Filter` ; name ; properties (from practice) |
| `MENUNODES` | `Root` `Menu` `MenuGroup` `MenuItem` or blank ; `[{GUID}]` ; properties (from practice) |

- **FMT-042** `[CORPUS]` Nesting comes from the indent column: an entry's parent is the nearest earlier entry with a smaller indent.
- **FMT-043** `[CORPUS]` GUIDs are wrapped `[{…}]`, so an entry can start with a second `{`.

## The CODE section

- **FMT-050** `[CORPUS]` Order: optional global `VAR`, functions, events, then the documentation trigger.

```
CODE
{
  VAR
    Customer@1000 : Record 18;

  PROCEDURE Check@1(VAR Rec@1000 : Record 18) : Boolean;
  BEGIN
  END;

  BEGIN
  {
    free-text object documentation
  }
  END.
}
```

- **FMT-051** `[CORPUS]` The documentation trigger is the last `BEGIN … END.` with a **period**. Its brace block is prose.
- **FMT-052** `[CORPUS]` C/SIDE numbers every declaration: `Name@1000`. The number is identity to C/SIDE, not part of the name. It must be unique in its scope, survives renames, and must be kept on edit. Ids generated for control add-in events are negative: `EVENT PingPong@-17::AddInReady@2();` (from practice). New declarations need an unused one (see DCL-004).

## What an edit must preserve

- **FMT-060** Encoding, line endings, `@` numbers, column layout and untouched text stay byte-identical. Any feature that edits (rename, quick fix, formatting) is tested by round trip: parse, print, compare bytes.
- **FMT-061** Comments survive an import only inside a body. One written above a `PROCEDURE` line is lost. The first place that survives is the line after `BEGIN`. So that is where a comment of ours stands that silences problems: `// cal-off unknown-name: comes with an add-in`, for the function or trigger around it. One that is about a single line stands anywhere in the body, above that line: `// cal-ignore-rule commit-in-loop`.
- **FMT-062** `[CORPUS]` `//` is a comment only inside code. Among fields, properties or menu nodes it would become part of the data, so nothing may insert one there.
