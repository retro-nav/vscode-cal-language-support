// Q-COR-2, Q-COR-3, FMT-060: whatever is typed or broken, the tree covers the text, and reading a part gives the same as reading everything.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { CalDocument, K, Lines, decode, detectEncoding, folds, outline, selections } from '../src/index.ts';
import { dump, walk } from './shape.ts';

const read = (f: string) => { const b = new Uint8Array(readFileSync(f)); return decode(b, detectEncoding(b).encoding); };
const list = (d: string): string[] => (existsSync(d) ? readdirSync(d, { withFileTypes: true, recursive: true }).filter(e => e.isFile() && /\.txt$/i.test(e.name)).map(e => join(e.parentPath, e.name)).sort() : []);
const cases = list('conformance').map(f => [f, read(f)] as const);
const real = list('corpus/cal-open-library').map(f => [f, read(f)] as const).filter(([, t]) => t.length > 500 && t.length < 30000);

/** Always the same numbers, so that a failure can be repeated. */
const random = (seed: number) => () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const SNIPPETS = [';', "'", '"', '{', '}', '(', ')', '[', ']', 'BEGIN', 'END', 'END;', ' ELSE ', '//', '\r\n', ' ', 'x', '=', ':=', 'PROCEDURE A@9();', 'VAR', '1', '..', 'CASE x OF', '@', ',', '}\r\n', '{ 5 ;'];

function sound(doc: CalDocument, where: string) {
  expect(doc.root.width, where).toBe(doc.text.length);
  for (const p of walk(doc)) if (p.node.kind === K.Whitespace && /[^\s\x00-\x1f\ufeff]/.test(doc.slice(p))) expect.fail(`${where}: text hidden as space: ${doc.slice(p)}`);
}
function change(rnd: () => number, text: string) {
  const start = Math.floor(rnd() * text.length), kind = rnd();
  const end = kind < 0.4 ? start : Math.min(text.length, start + 1 + Math.floor(rnd() * (kind < 0.9 ? 4 : 200)));
  return { start, end, text: kind >= 0.4 && rnd() < 0.5 ? '' : SNIPPETS[Math.floor(rnd() * SNIPPETS.length)] };
}
function type(files: readonly (readonly [string, string])[], perFile: number, seed: number) {
  const rnd = random(seed);
  let parts = 0, total = 0;
  for (const [file, text] of files) {
    const doc = new CalDocument(text);
    for (let i = 0; i < perFile; i++) {
      const e = change(rnd, doc.text), before = doc.text;
      doc.edit(e);
      total++;
      if (doc.lastParse === 'part') {
        parts++;
        if (dump(doc.root) !== dump(new CalDocument(doc.text).root)) expect.fail(`${file}: ${JSON.stringify(e)} at …${before.slice(Math.max(0, e.start - 60), e.start)}│${before.slice(e.start, e.end + 40)}…`);
      }
      sound(doc, `${file} ${JSON.stringify(e)}`);
      if (i % 4 === 3) doc.edit({ start: 0, end: doc.text.length, text }); // start again before nothing is left
    }
  }
  return { parts, total };
}

test('typing in the cases', () => { expect(type(cases, 60, 1).total).toBeGreaterThan(1000); });
test.runIf(real.length)('typing in real objects', () => { const { parts, total } = type(real, 12, 2); expect(parts / total).toBeGreaterThan(0.4); });

test('half a file, missing lines, shuffled lines', () => {
  const rnd = random(3);
  for (const [file, text] of [...cases, ...real.slice(0, 40)]) {
    const lines = text.split('\r\n');
    const variants = [text.slice(0, text.length / 2), text.slice(text.length / 2), lines.filter((_, i) => i % 5).join('\r\n'), lines.flatMap(l => (rnd() < 0.1 ? [l, '§$ } ] %&'] : [l])).join('\r\n'), [...lines].sort(() => rnd() - 0.5).join('\r\n'), text + text];
    for (const [i, v] of variants.entries()) {
      const doc = new CalDocument(v);
      sound(doc, `${file} variant ${i}`);
      outline(doc); folds(doc, new Lines(v)); selections(doc, v.length >> 1);
    }
  }
});

test('A9: without any single token, the functions after the damage stay the same', () => {
  const [, text] = cases.find(([f]) => f.includes('DCL-030'))!;
  const doc = new CalDocument(text);
  const functions = [...walk(doc)].filter(p => p.node.kind === K.Function);
  const last = functions.at(-1)!, wanted = dump(last.node);
  let checked = 0;
  for (const p of walk(doc)) {
    if (p.node.children || p.node.kind <= K.BlockComment || p.start < functions[0].start || p.start >= functions[1].start || !p.node.width) continue;
    const broken = new CalDocument(text.slice(0, p.start) + text.slice(p.start + p.node.width));
    const now = [...walk(broken)].filter(q => q.node.kind === K.Function).at(-1);
    expect(now && dump(now.node), `without ${doc.slice(p)}`).toBe(wanted);
    checked++;
  }
  expect(checked).toBeGreaterThan(30);
});

test('nothing nests without limit', () => {
  const wrap = (s: string) => `OBJECT Codeunit 1 A\r\n{\r\n  CODE\r\n  {\r\n    PROCEDURE A@1();\r\n    BEGIN\r\n${s}\r\n    END;\r\n\r\n    BEGIN\r\n    END.\r\n  }\r\n}\r\n`;
  for (const s of ['('.repeat(50000), 'x := ' + '-'.repeat(50000) + '1;', 'IF a THEN '.repeat(20000), 'BEGIN '.repeat(20000), 'x[' .repeat(20000), 'IF a THEN b ELSE '.repeat(20000), '{'.repeat(50000)]) {
    const doc = new CalDocument(wrap(s));
    sound(doc, s.slice(0, 20));
    outline(doc); folds(doc, new Lines(doc.text)); selections(doc, doc.text.length >> 1);
  }
});
