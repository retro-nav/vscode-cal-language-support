// Runs every case in conformance/. The format is described in conformance/README.md.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { CalDocument, Lines, K, childrenOf, decode, detectEncoding, encode, folds, kindName, outline, textConstant } from '../src/index.ts';
import { outlineLines, shape, walk } from './shape.ts';

interface Expected {
  assumes?: string; encoding?: string; problems?: string[]; gaps?: number; shapes?: Record<string, string>; nodes?: string[]; absent?: string[];
  outline?: string[]; folds?: string[]; constants?: Record<string, string[]>; rename?: { from: string; to: string };
}
const KEYS = new Set(['assumes', 'encoding', 'problems', 'gaps', 'shapes', 'nodes', 'absent', 'outline', 'folds', 'constants', 'rename']);
const root = 'conformance';
const cases = readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory())
  .flatMap(d => readdirSync(join(root, d.name)).map(n => join(root, d.name, n)));

describe('conformance', () => {
  test('there are cases', () => expect(cases.length).toBeGreaterThan(0));
  test.each(cases)('%s', dir => {
    const bytes = new Uint8Array(readFileSync(join(dir, 'input.txt')));
    const expected: Expected = JSON.parse(readFileSync(join(dir, 'expected.json'), 'utf8'));
    for (const k of Object.keys(expected)) expect(KEYS, `unknown key ${k}`).toContain(k);
    const { encoding } = detectEncoding(bytes);
    if (expected.encoding) expect(encoding).toBe(expected.encoding);
    const text = decode(bytes, encoding);
    expect(encode(text, encoding)).toEqual(bytes);

    const doc = new CalDocument(text), lines = new Lines(text);
    expect(doc.root.width).toBe(text.length);
    const line = (at: number) => lines.position(at).line + 1;
    expect(doc.problems().map(p => `${line(p.start)} ${p.code}`)).toEqual(expected.problems ?? []);
    expect(doc.gaps()).toBe(expected.gaps ?? 0);

    const all = [...walk(doc)];
    for (const [source, wanted] of Object.entries(expected.shapes ?? {})) {
      // Everywhere this source stands; where several nodes cover exactly it, the outermost.
      const found = all.filter(p => p.node.children && doc.slice(p) === source).filter((p, i, same) => p.start !== same[i - 1]?.start);
      expect(found.length, `missing: ${source}`).toBeGreaterThan(0);
      for (const f of found) expect(shape(doc, f), source).toBe(wanted);
    }
    const seen = new Set(all.map(p => `${kindName(p.node.kind)} ${doc.slice(p)}`));
    for (const n of expected.nodes ?? []) expect(seen.has(n), `missing: ${n}`).toBe(true);
    for (const n of expected.absent ?? []) expect([...seen].filter(s => s === n || (!n.includes(' ') && s.startsWith(`${n} `)))).toEqual([]);
    if (expected.outline) expect(outlineLines(outline(doc))).toEqual(expected.outline);
    if (expected.folds) {
      const got = folds(doc, lines).map(f => `${f.start + 1}-${f.end + 1}${f.kind ? ` ${f.kind}` : ''}`);
      for (const f of expected.folds) expect(got).toContain(f);
    }
    for (const [name, wanted] of Object.entries(expected.constants ?? {})) {
      const declared = all.find(p => p.node.kind === K.VarDecl && doc.slice(p).startsWith(`${name}@`));
      const constant = declared && [...childrenOf(declared)].find(p => p.node.kind === K.TextConst);
      expect(constant && textConstant(doc, constant).map(t => `${t.language}=${t.text}`), name).toEqual(wanted);
    }
    if (expected.rename) { // an edit changes these characters and no others (FMT-060)
      const { from, to } = expected.rename, at = text.indexOf(from);
      doc.edit({ start: at, end: at + from.length, text: to });
      const out = encode(doc.text, encoding) as Uint8Array;
      const part = (t: string) => [...encode(t, encoding) as Uint8Array];
      expect([...out]).toEqual([...bytes.slice(0, part(text.slice(0, at)).length), ...part(to), ...bytes.slice(bytes.length - part(text.slice(at + from.length)).length)]);
    }
    expect(existsSync(dir)).toBe(true);
  });
});
