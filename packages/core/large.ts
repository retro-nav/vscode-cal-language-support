// One object of 3.5 MB, joined from the functions of cal-open-library, to measure with (Q-PER-1).
import { readFileSync, readdirSync } from 'node:fs';
import { CalDocument, K, childrenOf } from './src/index.ts';

const dir = 'corpus/cal-open-library/BaseApp';
const TARGET = 3_500_000;
/** The same as a table: fields of 1.2 MB before the code, and text in the documentation. The places are for typing. */
export function largeTable() {
  let fields = '';
  for (let i = 1; fields.length < 1_200_000; i++) {
    fields += `    { ${i}   ;   ;Field ${i}         ;Code20        ;OnValidate=BEGIN\r\n                                                                Total := 1;\r\n                                                              END;\r\n\r\n                                                   CaptionML=[DEU=Feld;\r\n                                                              ENU=Field] }\r\n`;
  }
  const text = largeObject(TARGET - fields.length)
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
export function largeObject(size = TARGET): string {
  const functions: string[] = [];
  for (const f of readdirSync(dir)
    .filter((n) => /\.txt$/i.test(n))
    .sort()) {
    const doc = new CalDocument(readFileSync(`${dir}/${f}`, 'latin1'));
    for (const o of childrenOf({ node: doc.root, start: 0 })) {
      for (const s of childrenOf(o)) {
        if (s.node.kind === K.Section) {
          for (const p of childrenOf(s)) {
            if (p.node.kind === K.Function) {
              functions.push(doc.slice(p));
            }
          }
        }
      }
    }
  }
  let code = '';
  let n = 0;
  while (code.length < size) {
    code += `    ${functions[n++ % functions.length]}\r\n\r\n`;
  }
  const globals = Array.from({ length: 300 }, (_, i) => `      Global${i}@${i + 1} : Integer;\r\n`).join('');
  return `OBJECT Codeunit 50000 Large\r\n{\r\n  PROPERTIES\r\n  {\r\n  }\r\n  CODE\r\n  {\r\n    VAR\r\n${globals}\r\n${code}    BEGIN\r\n    END.\r\n  }\r\n}\r\n`;
}
