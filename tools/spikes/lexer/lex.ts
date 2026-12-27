// Spike: minimal context-aware C/AL lexer + symbol scan. Erasable-only TS, run with node --experimental-strip-types.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const ID = 1, QID = 2, STR = 3, NUM = 4, OP = 5, COM = 6, BR = 7;
const CLS = new Uint8Array(65536);
for (let c = 0; c < 65536; c++) {
  if (c === 32 || c === 9 || c === 10 || c === 13) CLS[c] = 1;
  else if (c >= 48 && c <= 57) CLS[c] = 2;
  else if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c > 127) CLS[c] = 3;
}
export interface Lexed { n: number; kind: Uint8Array; start: Uint32Array; end: Uint32Array }
export function lex(s: string): Lexed {
  let cap = (s.length >> 2) + 16, n = 0;
  let kind = new Uint8Array(cap), start = new Uint32Array(cap), end = new Uint32Array(cap);
  const len = s.length; let i = 0; let code = false;
  while (i < len) {
    const c = s.charCodeAt(i), k = CLS[c];
    if (k === 1) { i++; continue; }
    const b = i; let t = OP;
    if (k === 3) { i++; while (i < len && CLS[s.charCodeAt(i)] >= 2) i++; t = ID;
      if (i - b === 4 && c === 67 && s.startsWith('CODE', b) && (b < 3 || s.charCodeAt(b - 3) === 10)) code = true;
      else if (i - b === 6 && c === 79 && (b === 0 || s.charCodeAt(b - 1) === 10) && s.startsWith('OBJECT', b)) code = false;
    } else if (k === 2) { i++; while (i < len && CLS[s.charCodeAt(i)] === 2) i++;
      if (i + 1 < len && s.charCodeAt(i) === 46 && CLS[s.charCodeAt(i + 1)] === 2) { i++; while (i < len && CLS[s.charCodeAt(i)] === 2) i++; } t = NUM;
    } else if (c === 39 && code) { i++; for (; i < len; i++) { const d = s.charCodeAt(i); if (d === 39) { if (s.charCodeAt(i + 1) === 39) { i++; continue; } i++; break; } if (d === 10) break; } t = STR;
    } else if (c === 34) { i++; while (i < len) { const d = s.charCodeAt(i++); if (d === 34 || d === 10) break; } t = QID;
    } else if (c === 47 && s.charCodeAt(i + 1) === 47) { while (i < len && s.charCodeAt(i) !== 10) i++; t = COM;
    } else if (c === 123) { i++; if (code && s.charCodeAt(b - 1) !== 10 && !(b >= 2 && s.charCodeAt(b - 3) === 10 && s.charCodeAt(b-1)===32 && s.charCodeAt(b-2)===32)) { while (i < len && s.charCodeAt(i++) !== 125); t = COM; } else t = BR;
    } else if (c === 125) { i++; t = BR;
    } else { i++; const d = s.charCodeAt(i); if ((c === 58 && (d === 61 || d === 58)) || (c === 46 && d === 46) || (d === 61 && (c === 60 || c === 62 || c === 43 || c === 45 || c === 42 || c === 47)) || (c === 60 && d === 62)) i++; }
    if (n === cap) { cap *= 2; const k2 = new Uint8Array(cap); k2.set(kind); kind = k2; const s2 = new Uint32Array(cap); s2.set(start); start = s2; const e2 = new Uint32Array(cap); e2.set(end); end = e2; }
    kind[n] = t; start[n] = b; end[n] = i; n++;
  }
  return { n, kind, start, end };
}
export interface Sym { name: string; at: number }
export function symbols(s: string, L: Lexed): Sym[] {
  const out: Sym[] = [];
  for (let i = 0; i + 1 < L.n; i++) {
    if (L.kind[i] !== ID) continue;
    const l = L.end[i] - L.start[i], b = L.start[i];
    if ((l === 9 && s.startsWith('PROCEDURE', b)) && (L.kind[i + 1] === ID || L.kind[i + 1] === QID)) out.push({ name: s.slice(L.start[i + 1], L.end[i + 1]), at: b });
  }
  return out;
}
function run(files: string[]) {
  let tok = 0, sym = 0, bytes = 0; const keep: Sym[][] = [];
  for (const f of files) { const b = readFileSync(f); bytes += b.length; const s = b.toString('latin1'); const L = lex(s); tok += L.n; const y = symbols(s, L); sym += y.length; keep.push(y); }
  return { tok, sym, bytes, kept: keep.length };
}
if (!isMainThread) { parentPort!.postMessage(run(workerData)); }
else {
  const dir = process.argv[2], jobs = +process.argv[3]; const files = readdirSync(dir).sort().map(f => join(dir, f));
  const t0 = performance.now();
  const parts = jobs === 1 ? [run(files)] : await Promise.all(Array.from({ length: jobs }, (_, j) => new Promise<any>((ok, no) => { const w = new Worker(new URL(import.meta.url), { workerData: files.filter((_, i) => i % jobs === j) }); w.on('message', ok); w.on('error', no); })));
  const r = parts.reduce((a, b) => ({ tok: a.tok + b.tok, sym: a.sym + b.sym, bytes: a.bytes + b.bytes }));
  const cold = performance.now() - t0;
  const big = readFileSync(process.argv[4]).toString('latin1'); const ts: number[] = [];
  for (let i = 0; i < 30; i++) { const a = performance.now(); const L = lex(big); symbols(big, L); ts.push(performance.now() - a); }
  console.log(JSON.stringify({ lang: 'ts', jobs, ...r, cold_ms: Math.round(cold), rss_mb: Math.round(process.resourceUsage().maxRSS / 1024), big_mb: +(big.length / 1e6).toFixed(2), big_first_ms: +ts[0].toFixed(1), big_median_ms: +ts.sort((a, b) => a - b)[15].toFixed(1) }));
}
