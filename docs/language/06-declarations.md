# 06 Declarations

*Came here from a message in VS Code? [Which errors there are, and how to switch one off](../features.md#errors).*

```ebnf
VarSection  = "VAR" { VarDecl } ;
VarDecl     = Name "@" Int ":" ( Type | TextConst ) ";" ;
TextConst   = "TextConst" String { "," String } ;
Function    = { Attribute } [ "LOCAL" ] "PROCEDURE" Name [ "@" Int ] "(" [ Params ] ")"
              [ [ Name [ "@" Int ] ] ":" Type ] ";" [ VarSection ] Block ";" ;
Params      = Param { ";" Param } ;
Param       = [ "VAR" ] Name "@" Int ":" Type ;
Event       = "EVENT" Name "@" Int "::" Name "@" Int "(" [ Params ] ")" ";" [ VarSection ] Block ";" ;
Attribute   = "[" Identifier [ "(" [ ArgumentText ] ")" ] "]" ;
```

## Variables

- **DCL-001** `[MS]` Global to the object, or local to one function or trigger. A local may shadow a global. Names are unique within one scope. Resolve through the scope, never by searching for the name: a parameter and a global can share a name but have different option lists (from practice).
- **DCL-002** `[MS]` Every variable starts at its type's default. There is no "uninitialised" value; a variable that is read but never set is suspicious, not wrong.
- **DCL-003** `[MS]` Parameters are by value unless marked `VAR`. A by-value record is a *copy*, so changes and filters are lost.
- **DCL-004** `[CORPUS]` Numbers after `@` are unique within their scope. C/SIDE assigns 1000 upwards for variables and 1 upwards for functions; developer licences use their own range (from practice). When we generate a declaration, use one above the highest number in the scope, or in the configured range.
- **DCL-005** A `VAR` section can hold empty declarations: `VAR ; BEGIN`. A public export of a working report has one. Accept them silently.

## Text constants

- **DCL-010** `[CORPUS]` `Text001@1000 : TextConst 'ENU=Hello %1;DEU=Hallo %1';`. Each part is `LCID-name=text`; `ENU` is the development language.
- **DCL-011** `[CORPUS]` A text containing `;`, `"` or a leading or trailing space is wrapped in `"…"` with `""` for a quote. `''` is an apostrophe, as in every string.
- **DCL-012** `[PRODUCT]` `@@@=` is a translator's note, not a language. It often names the placeholders: `@@@="%1=customer name"`. Use it in hover and signature help; never treat it as a translation.
- **DCL-013** Long constants are split over lines, each fragment in its own quotes, with or without a comma: `'ENU=…',` `'DEU=…';`. All fragments form one value.
- **DCL-014** A constant can have no value (`Text001@1 : TextConst;`), no language (`'Nothing to post.'`), or only a note (`'@@@=not used'`). The first and last have no text to show. `[MS]` What somebody types in C/SIDE is stored under the current language ([ConstValue](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/constvalue-property)). `[PRODUCT]` All 16,118 constants in CRONUS's compiled code name a language, and so do all 1,189 in 229 real exports. `[OPEN]` In which language a text without one is shown, nobody has proven (OQ-25).
- **DCL-015** Every language should use the same **set** of placeholders. Their order and number may differ, since word order does. `%1` serves `STRSUBSTNO` and messages, `#1####` and `@1@@@@` serve `Dialog`. `% 1` with a space is a typing error: it is printed as it stands. So is a lone `%` as in `50% off`, which is correct. Whether NAV fills the `%2` in `%20` or `%2F`, as in an address, is not known, nor the `%10` in `100%100`: parameter help offers them, and no check relies on them.
- **DCL-016** `[PRODUCT]` Of the 2,786 notes in CRONUS, 997 name placeholders as `%1 = name`, 194 as `%1 - name`, 37 as `%1: name`, and 954 say `{Locked}` (*do not translate*). Some 170 are sentences such as `%1 is the name of an add-in`, and 431 have no placeholder. Read only the first three forms; show the rest as text.
- **DCL-017** **A language that is missing is no error.** `[MS]` NAV then takes the text of the primary language, next the global language, and at last that of the localized version: *Text is always displayed* ([languages](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/viewing-the-application-in-different-languages)). `[PRODUCT]` It compiles: in pages 9024 and 9026 one tooltip has `ENG` and `ENU`, all others only `ENU`. So the user reads another language, and nobody is told.

## Functions

- **DCL-020** `[CORPUS]` Without `LOCAL` a function is callable from other objects.
- **DCL-027** `[PRODUCT]` `[External]` and `[Internal]` are the values of the function property `FunctionVisibility`, which is separate from `LOCAL`. Other C/AL objects may call a function with either (DCL-020). From practice: `External` makes it part of the interface for AL extensions, and without an attribute it is `Internal`; no topic of Microsoft that we found says so.
- **DCL-028** **A function without `[External]` can still be called from outside.** `[MS]` Codeunit 5313 is meant to be published as a [web service](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/how-to--publish-a-web-service). `[PRODUCT]` Its seven public functions are compiled as `Internal`, and no object in CRONUS has a variable of it. Which objects are published stands in a table, not in their text.
- **DCL-024** `[CORPUS]` The function's number can be missing in hand-edited files (`PROCEDURE SetAction(SoapAction@50014 : Text);`). Accept it.
- **DCL-021** `[CORPUS]` The return value can have a name, which is then a local variable: `PROCEDURE Month@46(…) Result : Text;`. `[PRODUCT]` The name may carry a number: `… ) ColValue@1000 : Decimal;`. From practice: In exports of older versions the number can stand there without a name: `… ) @1000 : Boolean;`. Then the value has no name.
- **DCL-026** `[PRODUCT]` A *named* return value is returned by `EXIT` without a value, and also at the final `END`. So a function that only assigns the name does return something.
- **DCL-022** No overloading: one name, one function per object. No object of CRONUS and of the public files has a name twice, but no source says that C/SIDE rejects it, so it is not reported.
- **DCL-023** `[MS]` A trigger body in a property has its own local `VAR`, but no signature in the text. Parameters and returns come from [`triggers.json`](../../catalog/triggers.json).

## Attributes

One per line, above the function. Property names in C/SIDE differ from attribute spelling in text; the attribute spelling is what we parse.

| Attribute | Meaning | Evidence |
| --- | --- | --- |
| `[External]` | part of the interface for AL extensions (DCL-027) | from practice |
| `[Internal]` | the opposite (DCL-027) | from practice |
| `[TryFunction]` | catches errors when its result is used; the Boolean return is implicit | `[MS]` |
| `[Integration]` `[Integration(TRUE)]` | integration event publisher; the arguments are `IncludeSender` and `GlobalVarAccess` | `[CORPUS]`, second argument from practice |
| `[Business]` `[Business(TRUE)]` | business event publisher | from practice |
| `[EventSubscriber(Codeunit,1798,OnAfterX,"",Skip,Skip)]` | event subscriber: type, id, event, element, on missing licence, on missing permission. The last three are optional; type and event are bare words, not `ObjectType::` or strings | `[CORPUS]` |
| `[Test]` | test function | `[CORPUS]` |
| `[HandlerFunctions(A,B)]` | handlers a test uses, by function name | `[CORPUS]` |
| `[TransactionModel(…)]`, `[TestPermissions(…)]` | test behaviour | `[CORPUS]`, and from practice |
| `[MessageHandler]` `[ConfirmHandler]` `[StrMenuHandler]` `[PageHandler]` `[ModalPageHandler]` `[ReportHandler]` `[RequestPageHandler]` `[FilterPageHandler]` `[HyperlinkHandler]` | UI handlers in test codeunits | names `[MS]`, four seen in `[CORPUS]` |
| `[SendNotificationHandler]` `[RecallNotificationHandler]` `[SessionSettingsHandler]` | further handlers; the notification ones return a Boolean, *handled or not* | names `[PRODUCT]` |
| `[UpgradePerCompany]` `[UpgradePerDatabase]` `[TableSyncSetup]` `[CheckPrecondition]` | upgrade codeunits | names `[MS]`, spelling from practice |
| `[ServiceEnabled]` `[Normal]` `[NonDebuggable…]` | service, default, debugger visibility | from practice |

- **DCL-030** Unknown attributes are accepted and kept. Arguments can be empty (`[EventSubscriber(Codeunit,80,OnAfterPost,,Skip)]`), and an attribute may stand on the same line as its `PROCEDURE` (from practice). `[j]` after a name is an index, never an attribute.
- **DCL-031** `[CORPUS]` `HandlerFunctions` arguments are references to functions of the same codeunit.
- **DCL-032** A function with an event, test, handler or upgrade attribute is called by the platform. "Never called" and "unused parameter" do not apply. The same holds for `EVENT` functions, for everything in codeunits with a `Subtype`, and for `OnBeforeTestRun` and `OnAfterTestRun` of a test runner, which are triggers and have no attribute ([OnBeforeTestRun](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/onbeforetestrun-trigger), `[MS]`). `[MS]` A function that a button of a notification runs is named only in a text, as in `Note.ADDACTION(Caption,CODEUNIT::Harbour,'ShowHelp')`, and gets the `Notification` as its parameter ([ADDACTION](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/function-notificationaddaction)). `[PRODUCT]` The web service passes an `ActionContext` to a function with `[ServiceEnabled]`: 18 of the 19 in CRONUS have exactly this parameter. From practice: Up to NAV 2017 the platform calls functions of codeunit 1 with fixed parameters.

- **DCL-048** Each kind of handler has fixed parameters; only their names are free. `[PRODUCT]` C/SIDE states every row in its messages (`fin.etx`, 401 to 407, 417 to 419, 423 and 424). `[MS]` for most of them ([handler functions](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/how-to--create-handler-functions)).

| Handler | Parameters |
| --- | --- |
| `MessageHandler`, `HyperlinkHandler` | `Message : Text[1024]` |
| `ConfirmHandler` | `Question : Text[1024]`, `VAR Reply : Boolean` |
| `StrMenuHandler` | `Options : Text[1024]`, `VAR Choice : Integer`, `Instruction : Text[1024]` |
| `PageHandler` | `VAR P : Page n` or `VAR P : TestPage n` |
| `ModalPageHandler` | `VAR P : Page n` and `VAR Response : Action`, or `VAR P : TestPage n` |
| `ReportHandler`, `RequestPageHandler` | `VAR R : Report n`; `VAR R : TestRequestPage n` |
| `FilterPageHandler` | one or more `VAR R : RecordRef`; returns a Boolean |
| `SendNotificationHandler`, `RecallNotificationHandler` | `VAR N : Notification`; returns a Boolean |
| `SessionSettingsHandler` | `VAR S : SessionSettings`; returns a Boolean |

## Events

([Event types](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/event-types), [Publishing](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/publishing-events), [Subscribing](https://learn.microsoft.com/en-us/previous-versions/dynamicsnav-2018-developer/subscribing-to-events))

- **DCL-040** `[MS]` A publisher has an empty body (comments allowed), no return value and no variables. Calling it raises the event.
- **DCL-041** `[MS]` A subscriber lives in a codeunit and names its publisher in the attribute. Business event subscribers must match the publisher's parameters; integration event subscribers may use a subset. `[PRODUCT]` In CRONUS all 709 parameters of the 445 subscribers to integration events have the publisher's **name**, and 73 of them stand at another place than there, so the place does not decide. From practice: The name does; renaming a publisher's parameter breaks its subscribers. For `VAR` see DCL-047.
- **DCL-047** `[OPEN]` [OQ-27](open-questions.md) Whether a subscriber runs whose `VAR` differs from the publisher's. Reported to be skipped at run time without a message, but 23 parameters in CRONUS differ: 22 leave out the publisher's `VAR`, among them those for the approval of customers, vendors and items, and one adds a `VAR`. So a difference is no mistake that may be reported. An `IsHandled` parameter needs `VAR` in any case: without it, the subscriber sets a copy.
- **DCL-042** `[MS]` With `IncludeSender`, the subscriber gets the publisher object as an extra first `VAR` parameter. With `GlobalVarAccess` (integration only) it may also bind the publisher's globals by name.
- **DCL-043** `[MS]` Tables and pages publish trigger events with no source text: 10 for tables, 13 for pages, signatures in [`trigger-events.json`](../../catalog/trigger-events.json). For `OnBefore/AfterValidateEvent` the element argument is a field, for `OnBefore/AfterActionEvent` an action.
- **DCL-044** `[MS]` Subscribers run in no defined order. `EventSubscriberInstance=Manual` ones run only after `BINDSUBSCRIPTION`.
- **DCL-045** `[CORPUS]` `EVENT Var@1001::Name@10(…);` handles an event of a `WITHEVENTS` .NET or automation variable.
- **DCL-046** The link from publisher to subscriber exists only in the attribute, so nothing at the call site shows it. This is the most valuable cross-reference in NAV 2016+ code: definition, references, call hierarchy and code lens must all follow it.
