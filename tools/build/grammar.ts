// Writes the TextMate grammar (F-HL-1). It colours a file before the server has started, so it must know the sections too:
// braces are structure outside code and comments inside it (FMT-021).
import { writeFileSync } from 'node:fs';

/** Scope names for the groups of a pattern, in their order; an empty one leaves its group as it is. */
const captures = (...names: string[]) =>
  Object.fromEntries(names.flatMap((name, i) => (name ? [[String(i + 1), { name: `${name}.cal` }]] : [])));
const NAME = '[A-Za-z_\\x{80}-\\x{ffff}][\\w\\x{80}-\\x{ffff}]*';
const words = (list: string) => `(?i)(?<![\\w.])(${list.split(' ').join('|')})(?!\\w)`;
const VALUE_END = '(?=;[ \\t]*$)|(?=[ \\t]*\\}[ \\t]*$)|(?=^\\s*\\}[ \\t]*$)';
/** `: ARRAY [2] OF TEMPORARY Record 18` after a declared name; a CASE line also has a colon, but no number before it. */
const TYPE = `(?:[ \\t]*(:)[ \\t]*((?i:ARRAY)[ \\t]*\\[[\\d, ]+\\][ \\t]*(?i:OF)[ \\t]+)?((?i:TEMPORARY)[ \\t]+)?(${NAME}))?`;
/** `Found(Item): EXIT` in a CASE: what follows the colon is a statement, not the type of a return value. */
const STATEMENT_AFTER_LABEL = '[ \\t]*:[ \\t]*(?i:BEGIN|IF|CASE|FOR|FOREACH|WHILE|REPEAT|WITH|EXIT|ASSERTERROR)(?!\\w)';
const TRIGGER = '((?:(?:Import|Export)::)?On[A-Z]\\w*)(=)';

const grammar = {
  $schema: 'https://raw.githubusercontent.com/martinring/tmlanguage/master/tmlanguage.json',
  name: 'C/AL',
  scopeName: 'source.cal',
  patterns: [
    {
      match: '^(OBJECT)[ \\t]+(\\[?)[ \\t]*([A-Za-z]+)[ \\t]+(\\d+)[ \\t]*(.*?)[ \\t]*$',
      captures: captures(
        'keyword.other.object',
        'punctuation.definition.object',
        'storage.type.object',
        'constant.numeric.object',
        'entity.name.type.object',
      ),
    },
    { include: '#code-section' },
    { include: '#layout' },
    { include: '#section-name' },
    { include: '#trigger' },
    { include: '#texts' },
    { include: '#entry' },
    { include: '#property' },
  ],
  repository: {
    'code-section': {
      name: 'meta.section.code.cal',
      begin: '^([ \\t]*)(CODE)[ \\t]*$',
      beginCaptures: captures('', 'keyword.control.section'),
      end: '^\\1(\\})[ \\t]*$',
      endCaptures: captures('punctuation.section.block.end'),
      patterns: [
        { match: '^[ \\t]{0,2}(\\{)[ \\t]*$', captures: captures('punctuation.section.block.begin') },
        // The documentation is prose: its braces need not balance (FMT-051).
        { begin: '^    \\{[ \\t]*$', end: '^    \\}', name: 'comment.block.documentation.cal' },
        { include: '#code' },
      ],
    },
    layout: {
      name: 'meta.embedded.block.xml',
      begin: '^[ \\t]*(RDLDATA|WORDLAYOUT)[ \\t]*$',
      beginCaptures: captures('keyword.control.section'),
      end: '^[ \\t]*(END_OF_(?:RDLDATA|WORDLAYOUT))[ \\t]*$|^(?=\\})',
      endCaptures: captures('keyword.control.section'),
      patterns: [{ match: '^[ \\t]*\\{[ \\t]*$' }, { include: 'text.xml' }],
    },
    'section-name': {
      match:
        '^[ \\t]*(OBJECT-PROPERTIES|PROPERTIES|FIELDS|KEYS|FIELDGROUPS|CONTROLS|DATASET|REQUESTPAGE|LABELS|ELEMENTS|EVENTS|MENUNODES)[ \\t]*$',
      captures: captures('keyword.control.section'),
    },
    trigger: {
      name: 'meta.trigger.cal',
      begin: `${TRIGGER}(?=\\s*(?i:VAR|BEGIN)\\b)`,
      beginCaptures: captures('entity.name.function.trigger', 'keyword.operator.assignment.property'),
      end: '(?i)(?<=\\bEND);|(?=^\\s*\\}[ \\t]*$)',
      patterns: [{ include: '#block' }, { include: '#code' }],
    },
    block: {
      begin: '(?i)(?<![\\w.])(BEGIN|CASE)(?!\\w)',
      beginCaptures: captures('keyword.control'),
      end: '(?i)(?<![\\w.])(END)(?!\\w)',
      endCaptures: captures('keyword.control'),
      patterns: [{ include: '#block' }, { include: '#code' }],
    },
    // Captions and tooltips contain words that look like keywords (PRP-007), brackets and apostrophes (FMT-035).
    texts: {
      patterns: [
        {
          begin: '\\b(\\w+ML)(=)(\\[)',
          beginCaptures: captures(
            'variable.other.property',
            'keyword.operator.assignment.property',
            'punctuation.definition.string.begin',
          ),
          end: '(\\])(?=[ \\t]*;[ \\t]*$|[ \\t]*\\}[ \\t]*$)|(?=^\\s*\\}[ \\t]*$)',
          endCaptures: captures('punctuation.definition.string.end'),
          contentName: 'string.unquoted.text.cal',
          patterns: [{ include: '#language' }, { include: '#placeholder' }],
        },
        {
          begin: '\\b(\\w+ML|OptionString|Description|Version List|Name)(=)',
          beginCaptures: captures('variable.other.property', 'keyword.operator.assignment.property'),
          end: VALUE_END,
          contentName: 'string.unquoted.text.cal',
          patterns: [{ include: '#language' }, { include: '#placeholder' }],
        },
      ],
    },
    language: {
      match: '(?:(?<=[=\\[;])|^\\s*)([A-Z]{3}|@@@)(=)',
      captures: captures('constant.language.locale', 'keyword.operator.assignment.property'),
    },
    placeholder: { match: '%\\d+|#\\d+#*|@\\d+@+|\\\\', name: 'constant.other.placeholder.cal' },
    entry: {
      match:
        '^[ \\t]*(\\{)[ \\t]*([^;{}]*|\\[\\{[0-9A-Fa-f-]+\\}\\])(;)([^;=}]*)(;)([^;=}]*|\\[\\{[0-9A-Fa-f-]+\\}\\][ \\t]*)(?:(;)([^;=}]*)(?=;|[ \\t]*\\}|$))?',
      captures: captures(
        'punctuation.section.entry.begin',
        'constant.numeric.id',
        'punctuation.separator',
        'constant.numeric.indent',
        'punctuation.separator',
        'entity.name.tag.column',
        'punctuation.separator',
        'entity.name.tag.column',
      ),
    },
    property: {
      patterns: [
        {
          begin:
            '\\b(SourceExpr|StyleExpr|CaptionClass|AutoFormatExpr|DataCaptionExpr|TableIDExpr|Visible|Enabled|Editable|HideValue|ShowMandatory|QuickEntry)(=)',
          beginCaptures: captures('variable.other.property', 'keyword.operator.assignment.property'),
          end: VALUE_END,
          patterns: [
            { match: '(?<==)(?:Yes|No)(?=;|[ \\t]*\\}|$)', name: 'constant.language.boolean.cal' },
            { include: '#expression' },
          ],
        },
        {
          begin: '\\b(CalcFormula|TableRelation|\\w+View|\\w+Link|LinkFields|DataItemTableFilter|ColumnFilter)(=)',
          beginCaptures: captures('variable.other.property', 'keyword.operator.assignment.property'),
          end: VALUE_END,
          patterns: [
            {
              match:
                '(?i)\\b(WHERE|SORTING|ORDER|FIELD|CONST|FILTER|UPPERLIMIT|Sum|Exist|Count|Average|Min|Max|Lookup)(?=[ \\t]*\\()|\\b(IF|ELSE)\\b(?=[ \\t]*\\(|[ \\t]+["A-Z])',
              name: 'keyword.other.formula.cal',
            },
            { match: '"[^"]*"', name: 'variable.other.quoted.cal' },
          ],
        },
        {
          match: '(?<![^\\s;])([A-Za-z][A-Za-z0-9 /&.:_-]*)(=)(?:(Yes|No)(?=;|[ \\t]*\\}))?',
          captures: captures(
            'variable.other.property',
            'keyword.operator.assignment.property',
            'constant.language.boolean',
          ),
        },
      ],
    },
    code: {
      patterns: [
        { include: '#comments' },
        {
          match: `(?i)(?<![\\w.])(PROCEDURE|EVENT)[ \\t]+("[^"]*"|${NAME})`,
          captures: captures('storage.type.function', 'entity.name.function'),
        },
        {
          match: '^[ \\t]*(\\[)([A-Za-z]+)(?=\\(.*\\)\\]|\\])',
          captures: captures('punctuation.definition.attribute', 'entity.name.function.decorator'),
        },
        {
          match: `(@)(-?\\d+)${TYPE}`,
          captures: captures(
            'punctuation.definition.number',
            'comment.line.declaration-number',
            'punctuation.separator.type',
            'storage.modifier',
            'storage.modifier',
            'support.type',
          ),
        },
        {
          match: `\\)(?!${STATEMENT_AFTER_LABEL})${TYPE.slice(0, -1)}`,
          captures: captures('punctuation.separator.type', 'storage.modifier', 'storage.modifier', 'support.type'),
        },
        {
          match: words(
            'BEGIN END IF THEN ELSE CASE OF FOR FOREACH TO DOWNTO DO WHILE REPEAT UNTIL WITH EXIT ASSERTERROR',
          ),
          name: 'keyword.control.cal',
        },
        { match: words('VAR LOCAL PROCEDURE EVENT TEMPORARY ARRAY'), name: 'storage.modifier.cal' },
        { include: '#expression' },
      ],
    },
    comments: {
      patterns: [{ begin: '//', end: '$', name: 'comment.line.double-slash.cal' }, { include: '#block-comment' }],
    },
    'block-comment': { begin: '\\{', end: '\\}', name: 'comment.block.cal', patterns: [{ include: '#block-comment' }] },
    expression: {
      patterns: [
        { include: '#comments' },
        {
          begin: "'",
          end: "'(?!')|$",
          name: 'string.quoted.single.cal',
          patterns: [{ match: "''", name: 'constant.character.escape.cal' }, { include: '#placeholder' }],
        },
        { match: '"[^"]*"', name: 'variable.other.quoted.cal' },
        { match: words('AND OR XOR NOT DIV MOD IN'), name: 'keyword.operator.word.cal' },
        { match: words('TRUE FALSE'), name: 'constant.language.boolean.cal' },
        { match: '(?i)(?<![\\w"])\\d+(?:\\.\\d+)?(?:DT|D|T|L)?(?!\\w)', name: 'constant.numeric.cal' },
        { match: `(::)[ \\t]*(${NAME})`, captures: captures('punctuation.accessor', 'variable.other.enummember') },
        { match: `(${NAME})(?=\\()`, captures: captures('entity.name.function.call') },
        { match: ':=|\\+=|-=|\\*=|/=|<>|<=|>=|=|<|>|\\+|-|\\*|/', name: 'keyword.operator.cal' },
        { match: NAME, name: 'variable.other.cal' },
      ],
    },
  },
};
writeFileSync('packages/client/syntaxes/cal.tmLanguage.json', `${JSON.stringify(grammar, null, 2)}\n`);
