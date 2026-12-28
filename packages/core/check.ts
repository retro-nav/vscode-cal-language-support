// Runs the parser over real C/AL. Usage: node check.ts <text|listing> <folder> [first line pattern]
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { type Green, K, Parser, decode, detectEncoding, kindName, problems } from './src/index.ts';

const [mode, dir] = process.argv.slice(2);
const files = (d: string): string[] =>
  readdirSync(d).flatMap((n) => {
    const p = join(d, n);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
const totals = { files: 0, chars: 0, nodes: 0, problems: 0, gaps: 0, badTrivia: 0, badWidth: 0 };
const kinds: Record<string, number> = {};
let shown = 0;
let ms = 0;

function check(root: Green, text: string, base: number, whole: string, file: string) {
  totals.chars += text.length;
  if (root.width !== text.length) {
    totals.badWidth++;
    console.log(`WIDTH ${file}: ${root.width} of ${text.length}`);
  }
  const stack: [Green, number][] = [[root, 0]];
  while (stack.length) {
    const [n, at] = stack.pop()!;
    totals.nodes++;
    kinds[kindName(n.kind)] = (kinds[kindName(n.kind)] ?? 0) + 1;
    const where = (p: number) => {
      const a = whole.lastIndexOf('\n', base + p - 1) + 1;
      return `${file}:${whole.slice(0, base + p).split('\n').length} | ${whole
        .slice(a, a + 130)
        .split(/[\r\n]/)[0]
        .trim()}`;
    };
    if (n.kind === K.Whitespace && /\S/.test(text.slice(at, at + n.width).replace(/[\x00-\x20\ufeff]/g, ''))) {
      totals.badTrivia++;
      if (shown++ < 25) {
        console.log(`TRIVIA ${where(at)}`);
      }
    }
    if (n.kind === K.NotUnderstood) {
      totals.gaps++;
      if (shown++ < 25) {
        console.log(`GAP ${where(at)}`);
      }
    }
    for (const p of n.problems ?? []) {
      totals.problems++;
      if (shown++ < 25) {
        console.log(`${p.code} ${p.detail ?? ''} ${where(at + p.at)}`);
      }
      if (!problems[p.code]) {
        throw new Error(p.code);
      }
    }
    let c = at;
    for (const child of n.children ?? []) {
      if (child.children || child.kind === K.Whitespace || child.kind < 4) {
        stack.push([child, c]);
      } else {
        kinds[kindName(child.kind)] = (kinds[kindName(child.kind)] ?? 0) + 1;
      }
      c += child.width;
    }
  }
}
class Listing extends Parser {
  listing() {
    this.open(K.Block);
    this.start();
    this.statements();
    while (this.t !== K.EOF) {
      this.open(K.NotUnderstood);
      this.bump();
      this.close();
      this.statements();
    }
    this.flush();
    this.close();
    return this.take();
  }
}
for (const f of files(dir)) {
  if (mode === 'text') {
    if (!/\.(txt|cal|nav)$/i.test(f)) {
      continue;
    }
    const bytes = new Uint8Array(readFileSync(f));
    const text = decode(bytes, detectEncoding(bytes).encoding);
    if (!/^\uFEFF?\s*OBJECT /.test(text)) {
      continue;
    }
    totals.files++;
    const t0 = performance.now();
    const root = new Parser(text).document();
    ms += performance.now() - t0;
    check(root, text, 0, text, f.split('/').pop()!);
  } else if (f.endsWith('.code')) {
    const text = readFileSync(f, 'utf8').replace(/^\uFEFF/, '');
    totals.files++;
    const heads = [...text.matchAll(/^(?=\S)[^\n]*\n?/gm)];
    for (const [i, h] of heads.entries()) {
      const from = h.index + h[0].length;
      const to = heads[i + 1]?.index ?? text.length;
      const part = text.slice(from, to);
      if (!part.trim()) {
        continue;
      }
      const t0 = performance.now();
      const root = new Listing(part).listing();
      ms += performance.now() - t0;
      check(root, part, from, text, f.split('/').pop()!);
    }
  }
}
console.log(JSON.stringify({ ...totals, ms: Math.round(ms) }));
if (process.env.KINDS) {
  console.log(JSON.stringify(kinds));
}
process.exit(totals.files && !totals.problems && !totals.gaps && !totals.badTrivia && !totals.badWidth ? 0 : 1);
