// Spike: runs the written grammar over the debugger listings stored in a NAV database ("User AL Code").
// Listings have no VAR sections: a header at column 1, then the body. Everything in them has compiled, so any failure is a mistake in the grammar.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Fail, Parser, count } from './check.ts';

const dir = process.argv[2];
const facts: Record<string, Map<string, string>> = {};
const note = (kind: string, where: string, text: string) => { const m = (facts[kind] ??= new Map()); if (!m.has(text) || m.size < 2) m.set(text, where); totals[kind] = (totals[kind] ?? 0) + 1; };
const totals: Record<string, number> = {};
let failed = 0, bodies = 0, files = 0;

for (const f of readdirSync(dir).filter(n => n.endsWith('.code'))) {
  const s = readFileSync(join(dir, f), 'utf8').replace(/^\uFEFF/, '').replace(/\r/g, '');
  files++;
  const heads = [...s.matchAll(/^(?=\S)[^\n]*\n?/gm)];
  for (const [k, h] of heads.entries()) {
    const from = h.index + h[0].length, to = heads[k + 1]?.index ?? s.length;
    if (!s.slice(from, to).trim()) continue;
    const at = (i: number) => `${f}:${s.slice(0, i).split('\n').length}`;
    const line = (i: number) => s.slice(s.lastIndexOf('\n', i - 1) + 1, s.indexOf('\n', i)).trim().slice(0, 120);
    try {
      const p = new Parser(s, from, to);
      p.onFact = (kind, i) => note(kind, at(i), line(i));
      p.statements('\u0000end');
      if (p.c.k !== 'end') throw new Fail(p.c.at, `stopped at ${p.c.v}`);
      bodies++;
    } catch (e) { if (!(e instanceof Fail)) throw e; if (failed++ < 40) console.log(`${at(e.at)}: ${e.message} | ${line(e.at)}`); }
  }
}
console.log(JSON.stringify({ files, bodies, failed, ...count }));
for (const [k, m] of Object.entries(facts)) console.log(`${k}: ${totals[k]}\n${[...m].slice(0, 6).map(([t, w]) => `    ${w} ${t}`).join('\n')}`);
