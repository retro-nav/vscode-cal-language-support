// Measures Q-PER-1 on one object of 3.5 MB, joined from the functions of cal-open-library: opening it, and typing in it.
import { readFileSync, readdirSync } from 'node:fs';
import { CalDocument, K, Lines, childrenOf, folds, outline } from './src/index.ts';

const dir = 'corpus/cal-open-library/BaseApp', TARGET = 3_500_000, BUDGET = 100;
const functions: string[] = [];
for (const f of readdirSync(dir).filter(n => /\.txt$/i.test(n)).sort()) {
  const doc = new CalDocument(readFileSync(`${dir}/${f}`, 'latin1'));
  for (const o of childrenOf({ node: doc.root, start: 0 })) for (const s of childrenOf(o)) if (s.node.kind === K.Section)
    for (const p of childrenOf(s)) if (p.node.kind === K.Function) functions.push(doc.slice(p));
}
let code = '', n = 0;
while (code.length < TARGET) code += `    ${functions[n++ % functions.length]}\r\n\r\n`;
const globals = Array.from({ length: 300 }, (_, i) => `      Global${i}@${i + 1} : Integer;\r\n`).join('');
const text = `OBJECT Codeunit 50000 Large\r\n{\r\n  PROPERTIES\r\n  {\r\n  }\r\n  CODE\r\n  {\r\n    VAR\r\n${globals}\r\n${code}    BEGIN\r\n    END.\r\n  }\r\n}\r\n`;
const ms = (f: () => void) => { const t = performance.now(); f(); return performance.now() - t; };
const report = (name: string, times: number[]) => { times.sort((a, b) => a - b); console.log(`${name}: median ${times[times.length >> 1].toFixed(1)} ms, p95 ${times[Math.floor(times.length * 0.95)].toFixed(1)} ms`); return times[Math.floor(times.length * 0.95)]; };

console.log(`${(text.length / 1e6).toFixed(1)} million characters, ${n} functions`);
console.log(`first parse, cold: ${ms(() => new CalDocument(text)).toFixed(0)} ms`);
report('parse everything', Array.from({ length: 10 }, () => ms(() => new CalDocument(text))));
const doc = new CalDocument(text);
let seed = 1, parts = 0;
const keystroke = (what: string, behind = ' := ', after = '') => ms(() => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  let at = Math.floor((seed / 0x7fffffff) * doc.text.length * 0.99);
  at = doc.text.indexOf(behind, Math.max(0, doc.text.indexOf(after, at))) + behind.length;
  if (at < behind.length) throw new Error('no place to type');
  doc.edit({ start: at, end: at, text: what });
  if (doc.lastParse === 'part') parts++;
  new Lines(doc.text);
  doc.problems();
});
const plain = report('one key in a function: tree, lines, problems', Array.from({ length: 200 }, () => keystroke('1 + ')));
const signature = report('one key in the parameters of a function', Array.from({ length: 100 }, () => keystroke('Q@1:Integer;', '(', '    PROCEDURE ')));
const declaration = report('one key in the global variables', Array.from({ length: 100 }, () => { const at = doc.text.indexOf('Global150@') + 6; if (at < 6) throw new Error('no globals'); return ms(() => { doc.edit({ start: at, end: at, text: 'x' }); doc.edit({ start: at, end: at + 1, text: '' }); if (doc.lastParse === 'part') parts++; new Lines(doc.text); doc.problems(); }); }));
console.log(`read in part: ${parts} of 400`);
const lines = new Lines(doc.text);
report('outline', Array.from({ length: 10 }, () => ms(() => outline(doc))));
report('folding', Array.from({ length: 10 }, () => ms(() => folds(doc, lines))));
const header = new CalDocument(text.replace('Codeunit 50000', 'Codeunit x50000')), headerLines = new Lines(header.text);
const damaged = report('folding while the header is damaged', Array.from({ length: 5 }, () => ms(() => folds(header, headerLines))));
const worst = report('one key while a comment is open: everything', Array.from({ length: 20 }, () => keystroke('{')));
process.exit(Math.max(plain, signature, declaration) < BUDGET && damaged < BUDGET * 5 && worst < BUDGET * 5 ? 0 : 1);
