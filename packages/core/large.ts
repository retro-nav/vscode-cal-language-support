// One object of 3.5 MB, joined from the functions of cal-open-library, to measure with (Q-PER-1).
import { readFileSync, readdirSync } from 'node:fs';
import { CalDocument, K, childrenOf } from './src/index.ts';

const dir = 'corpus/cal-open-library/BaseApp', TARGET = 3_500_000;
export function largeObject(): string {
  const functions: string[] = [];
  for (const f of readdirSync(dir).filter(n => /\.txt$/i.test(n)).sort()) {
    const doc = new CalDocument(readFileSync(`${dir}/${f}`, 'latin1'));
    for (const o of childrenOf({ node: doc.root, start: 0 })) for (const s of childrenOf(o)) if (s.node.kind === K.Section)
      for (const p of childrenOf(s)) if (p.node.kind === K.Function) functions.push(doc.slice(p));
  }
  let code = '', n = 0;
  while (code.length < TARGET) code += `    ${functions[n++ % functions.length]}\r\n\r\n`;
  const globals = Array.from({ length: 300 }, (_, i) => `      Global${i}@${i + 1} : Integer;\r\n`).join('');
  return `OBJECT Codeunit 50000 Large\r\n{\r\n  PROPERTIES\r\n  {\r\n  }\r\n  CODE\r\n  {\r\n    VAR\r\n${globals}\r\n${code}    BEGIN\r\n    END.\r\n  }\r\n}\r\n`;
}
