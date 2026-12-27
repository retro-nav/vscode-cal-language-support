/** Kinds of tree elements. Tokens come first, nodes from `Document` on. */
export const K = {
  EOF: 0,
  // trivia
  Whitespace: 1, LineComment: 2, BlockComment: 3,
  // tokens in code
  Ident: 4, QuotedIdent: 5, Integer: 6, BigInteger: 7, Decimal: 8, Date: 9, Time: 10, DateTime: 11, Hex: 12, String: 13, Unknown: 14,
  Plus: 15, Minus: 16, Star: 17, Slash: 18, Eq: 19, NotEq: 20, Less: 21, LessEq: 22, Greater: 23, GreaterEq: 24,
  Assign: 25, PlusAssign: 26, MinusAssign: 27, StarAssign: 28, SlashAssign: 29,
  Colon: 30, ColonColon: 31, Dot: 32, DotDot: 33, Comma: 34, Semicolon: 35, LParen: 36, RParen: 37, LBracket: 38, RBracket: 39,
  At: 40, LBrace: 41, RBrace: 42,
  // reserved words (LEX-010)
  And: 43, Array: 44, AssertError: 45, Begin: 46, Case: 47, Div: 48, Do: 49, DownTo: 50, Else: 51, End: 52, Event: 53, Exit: 54,
  False: 55, For: 56, ForEach: 57, If: 58, In: 59, Local: 60, Mod: 61, Not: 62, Of: 63, Or: 64, Procedure: 65, Repeat: 66,
  Temporary: 67, Then: 68, To: 69, True: 70, Until: 71, Var: 72, While: 73, With: 74, Xor: 75,
  // tokens outside code
  Word: 76, ObjectName: 77, SectionName: 78, Column: 79, PropertyName: 80, Text: 81, Name: 82, Raw: 83, Missing: 84, LangCode: 85,

  Document: 100, ObjectDecl: 101, ObjectHeader: 102, Section: 103, Entry: 104, Property: 105, OpaqueBlock: 106,
  // property values
  TriggerBody: 110, ActionList: 111, LanguageList: 112, LanguageText: 113, OptionList: 114, OptionMember: 115, ExpressionValue: 116,
  ObjectReference: 117, FieldList: 118, CalcFormula: 119, TableRelation: 120, RelationTarget: 121, View: 122, Link: 123, Filter: 124,
  Permissions: 125, Permission: 126, SourceField: 127, FilterList: 128, Sorting: 129, Order: 130, TableReference: 131, FieldReference: 132,
  /** The owner in a link: a data item or element by its own name, or else a table (PRP-031, PRP-033). Only binding tells. */
  ElementReference: 133,
  // declarations
  VarSection: 140, VarDecl: 141, Type: 142, TextConst: 143, Function: 144, EventHandler: 145, Attribute: 146, AttributeArgument: 147,
  Parameters: 148, Parameter: 149, ReturnValue: 150, DocumentationTrigger: 151, DeclarationNumber: 152, Modifier: 153,
  // statements
  Block: 160, IfStatement: 161, CaseStatement: 162, CaseLine: 163, CaseElse: 164, ForStatement: 165, ForEachStatement: 166, WhileStatement: 167,
  RepeatStatement: 168, WithStatement: 169, AssertErrorStatement: 170, ExitStatement: 171, BreakStatement: 172, Assignment: 173, Call: 174,
  // expressions
  Comparison: 180, Sum: 181, Product: 182, Unary: 183, Postfix: 184, Member: 185, OptionAccess: 186, Index: 187, Arguments: 188,
  Parenthesized: 189, Set: 190, Range: 191,
  /** Input that was skipped. Counted; none may occur in compiled code (Q-COR-6). */
  NotUnderstood: 199,
};

const names: string[] = [];
for (const [name, value] of Object.entries(K)) names[value] = name;
export const kindName = (kind: number): string => names[kind] ?? `#${kind}`;

export const isTrivia = (kind: number) => kind >= K.Whitespace && kind <= K.BlockComment;
export const isReservedWord = (kind: number) => kind >= K.And && kind <= K.Xor;
