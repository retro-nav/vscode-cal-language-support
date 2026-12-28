// One object of 3.5 MB, joined from the functions of cal-open-library, to measure with (Q-PER-1).
import { readFileSync, readdirSync } from 'node:fs';
import { CalDocument, SyntaxKind, type Placed, childrenOf } from '../src/index.ts';

const FOLDER = 'corpus/cal-open-library/BaseApp';
const OBJECT_LENGTH = 3_500_000;
const FIELDS_LENGTH = 1_200_000;
const GLOBALS = 300;

/** The same as a table: fields of 1.2 MB before the code, and text in the documentation. The places are for typing. */
export function largeTable() {
  const fields = largeFields();
  const text = largeObject(OBJECT_LENGTH - fields.length)
    .replace('OBJECT Codeunit', 'OBJECT Table')
    .replace('  PROPERTIES\r\n  {\r\n', '  PROPERTIES\r\n  {\r\n    CaptionML=ENU=Large;\r\n')
    .replace('  CODE\r\n', `  FIELDS\r\n  {\r\n${fields}  }\r\n  CODE\r\n`)
    .replace(/BEGIN(\r\n {4})END\.(\r\n {2}\}\r\n\}\r\n)$/, 'BEGIN$1{$1  Changed$1}$1END.$2');
  return {
    text,
    places: {
      'the name of a field': text.indexOf(';Field 700 ') + 6,
      'a caption': text.indexOf('ENU=Field]', 600_000) + 6,
      'a property on one line': text.indexOf('ENU=Large') + 6,
      'the documentation': text.lastIndexOf('Changed') + 3,
    },
  };
}
function largeFields(): string {
  let fields = '';
  for (let i = 1; fields.length < FIELDS_LENGTH; i++) {
    fields += `    { ${i}   ;   ;Field ${i}         ;Code20        ;OnValidate=BEGIN\r\n                                                                Total := 1;\r\n                                                              END;\r\n\r\n                                                   CaptionML=[DEU=Feld;\r\n                                                              ENU=Field] }\r\n`;
  }
  return fields;
}

export function largeObject(length = OBJECT_LENGTH): string {
  const functions = libraryFunctions();
  let code = '';
  for (let i = 0; code.length < length; i++) {
    code += `    ${functions[i % functions.length]}\r\n\r\n`;
  }
  const globals = Array.from({ length: GLOBALS }, (_, i) => `      Global${i}@${i + 1} : Integer;\r\n`).join('');
  return `OBJECT Codeunit 50000 Large\r\n{\r\n  PROPERTIES\r\n  {\r\n  }\r\n  CODE\r\n  {\r\n    VAR\r\n${globals}\r\n${code}    BEGIN\r\n    END.\r\n  }\r\n}\r\n`;
}
/** The source of every function of the library. */
function libraryFunctions(): string[] {
  const files = readdirSync(FOLDER)
    .filter((name) => /\.txt$/i.test(name))
    .sort();
  return files.flatMap((name) => {
    const doc = new CalDocument(readFileSync(`${FOLDER}/${name}`, 'latin1'));
    return [...childrenOf({ node: doc.root, start: 0 })]
      .flatMap((object) => childrenOfKind(object, SyntaxKind.Section))
      .flatMap((section) => childrenOfKind(section, SyntaxKind.Function))
      .map((place) => doc.slice(place));
  });
}
const childrenOfKind = (place: Placed, kind: number) => [...childrenOf(place)].filter(({ node }) => node.kind === kind);
