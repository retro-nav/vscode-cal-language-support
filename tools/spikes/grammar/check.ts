// Spike: follows the EBNF of docs/language/04..06 literally and runs it over exported objects.
// Purpose: find mistakes in the written grammar. Not a starting point for the product parser.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

type Tok = { k: 'id' | 'qid' | 'str' | 'num' | 'op' | 'end'; v: string; u: string; at: number };
const KEYWORDS = new Set('AND ARRAY ASSERTERROR BEGIN CASE DIV DO DOWNTO ELSE END EVENT EXIT FALSE FOR FOREACH IF IN LOCAL MOD NOT OF OR PROCEDURE REPEAT TEMPORARY THEN TO TRUE UNTIL VAR WHILE WITH XOR'.split(' '));
const MODIFIERS = new Set(['INDATASET', 'WITHEVENTS', 'RUNONCLIENT', 'SUPPRESSDISPOSE', 'SECURITYFILTERING']);
const LEX = /\s+|\/\/[^\n]*|\{[^}]*\}|(?<str>'(?:[^'\n]|'')*')|(?<qid>"[^"\n]*")|(?<num>\d+(?:\.\d+)?(?:DT|D|T|L)?\b)|(?<id>[\p{L}_][\p{L}\p{N}_]*)|(?<op>:=|::|\.\.|<>|<=|>=|\+=|-=|\*=|\/=|[-+*\/=<>.,;:()[\]@])/uy;
export const count = { files: 0, functions: 0, triggers: 0, statements: 0, expressions: 0, sets: 0, typeNames: 0 };

export class Fail extends Error { at: number; constructor(at: number, m: string) { super(m); this.at = at; } }

export class Parser {
  t: Tok[] = []; i = 0; s: string;
  onFact: (kind: string, at: number) => void = () => {};
  constructor(s: string, from: number, to: number) {
    this.s = s;
    LEX.lastIndex = from;
    while (LEX.lastIndex < to) {
      const at = LEX.lastIndex, m = LEX.exec(s);
      if (!m) throw new Fail(at, `LEX: unexpected ${JSON.stringify(s[at])}`);
      for (const k of ['str', 'qid', 'num', 'id', 'op'] as const) if (m.groups![k] !== undefined) this.t.push({ k, v: m[0], u: m[0].toUpperCase(), at });
    }
    this.t.push({ k: 'end', v: '', u: '', at: to });
  }
  get c() { return this.t[this.i]; }
  is(u: string, o = 0) { const t = this.t[Math.min(this.i + o, this.t.length - 1)]; return (t.k === 'id' || t.k === 'op') && t.u === u; }
  eat(u: string) { if (!this.is(u)) return false; this.i++; return true; }
  need(u: string) { if (!this.eat(u)) throw new Fail(this.c.at, `expected ${u}, found ${this.c.v}`); }
  isName() { return this.c.k === 'qid' || (this.c.k === 'id' && !KEYWORDS.has(this.c.u)); }
  name() { if (!this.isName()) throw new Fail(this.c.at, `expected a name, found ${this.c.v}`); return this.t[this.i++]; }
  int() { if (this.c.k !== 'num') throw new Fail(this.c.at, `expected a number, found ${this.c.v}`); this.i++; }

  expr() {
    count.expressions++; this.sum();
    for (let n = 0; ['=', '<>', '<', '<=', '>', '>=', 'IN'].some(o => this.is(o)); n++) { if (n === 1) this.onFact('chained comparison', this.c.at); this.i++; if (this.is('[')) this.set(); else this.sum(); }
  }
  sum() { this.prod(); while (this.eat('+') || this.eat('-') || this.eat('OR')) this.prod(); }
  prod() { this.unary(); while (['*', '/', 'DIV', 'MOD', 'AND', 'XOR'].some(o => this.eat(o))) this.unary(); }
  unary() { while (this.eat('NOT') || this.eat('+') || this.eat('-')); this.postfix(); }
  postfix() {
    if (this.eat('(')) { this.expr(); this.need(')'); }
    else if (this.c.k === 'num' || this.c.k === 'str' || this.is('TRUE') || this.is('FALSE')) this.i++;
    else this.name();
    for (;;) {
      if (this.eat('.')) { if (this.c.k === 'id' || this.c.k === 'qid') this.i++; else this.name(); }
      else if (this.eat('::')) { if (this.c.k === 'num') this.onFact('option member as number', this.c.at); if (this.c.k === 'num' || this.c.k === 'id' || this.c.k === 'qid') this.i++; else this.name(); }
      else if (this.eat('[')) { do this.expr(); while (this.eat(',')); this.need(']'); }
      else if (this.eat('(')) { if (!this.eat(')')) { do this.expr(); while (this.eat(',')); this.need(')'); } }
      else return;
    }
  }
  set() { count.sets++; this.need('['); if (this.eat(']')) return; do this.element(); while (this.eat(',')); this.need(']'); }
  element() { if (this.is('..')) this.onFact('range open at start', this.c.at); else this.expr(); if (this.is('..') && (this.is(',', 1) || this.is(']', 1) || this.is(':', 1))) this.onFact('range open at end', this.c.at); if (this.eat('..') && !this.is(',') && !this.is(']') && !this.is(':')) this.expr(); }

  statements(...stop: string[]) { for (;;) { while (this.eat(';')); if (stop.some(x => this.is(x)) || this.c.k === 'end') return; this.statement(); if (this.c.k !== 'end' && !this.is(';') && !stop.some(x => this.is(x))) throw new Fail(this.c.at, `expected ; or ${stop}, found ${this.c.v}`); } }
  optional() { if (![';', 'ELSE', 'END', 'UNTIL'].some(x => this.is(x))) this.statement(); }
  statement(): void {
    count.statements++;
    if (this.eat('BEGIN')) { this.statements('END'); this.need('END'); }
    else if (this.eat('IF')) { this.expr(); this.need('THEN'); this.optional(); if (this.eat('ELSE')) this.optional(); }
    else if (this.eat('CASE')) {
      this.expr(); this.need('OF');
      for (;;) { while (this.eat(';')); if (this.is('END') || this.is('ELSE')) break; do this.element(); while (this.eat(',')); this.need(':'); this.optional(); if (!this.is(';') && !this.is('END') && !this.is('ELSE')) throw new Fail(this.c.at, `CASE line: found ${this.c.v}`); }
      if (this.eat('ELSE')) this.statements('END'); this.need('END');
    }
    else if (this.eat('FOR')) { this.postfix(); this.need(':='); this.expr(); if (!this.eat('DOWNTO')) this.need('TO'); this.expr(); this.need('DO'); this.optional(); }
    else if (this.eat('FOREACH')) { this.name(); this.need('IN'); this.expr(); this.need('DO'); this.optional(); }
    else if (this.eat('WHILE')) { this.expr(); this.need('DO'); this.optional(); }
    else if (this.eat('REPEAT')) { this.statements('UNTIL'); this.need('UNTIL'); this.expr(); }
    else if (this.eat('WITH')) { this.postfix(); this.need('DO'); this.optional(); }
    else if (this.eat('ASSERTERROR')) this.statement();
    else if (this.eat('EXIT')) { if (this.eat('(')) { this.expr(); this.need(')'); } }
    else { this.postfix(); if ([':=', '+=', '-=', '*=', '/='].some(o => this.eat(o))) this.expr(); }
  }

  number() { this.need('@'); this.eat('-'); this.int(); }
  type() {
    if (this.eat('ARRAY')) { this.need('['); do this.int(); while (this.eat(',')); this.need(']'); this.need('OF'); }
    this.eat('TEMPORARY');
    if (this.c.k === 'str') this.i++;
    else { this.name(); if (this.c.k === 'num' || this.c.k === 'qid') this.i++; else if (this.eat('[')) { this.int(); this.need(']'); } }
    while (MODIFIERS.has(this.c.u)) { this.i++; if (this.eat('(')) { this.name(); this.need(')'); } }
  }
  varSection() {
    if (!this.eat('VAR')) return;
    while (this.isName() && this.is('@', 1)) {
      const n = this.name(); if (n.k === 'id' && /^(TEXT|CODE|DATE|TIME|INTEGER|DECIMAL|BOOLEAN|FILE|FIELD|KEY|OBJECT|INSTREAM|OUTSTREAM|FIELDREF|RECORDREF|DATETIME|CHAR|BYTE)$/.test(n.u)) count.typeNames++;
      this.number(); this.need(':');
      if (this.eat('TEXTCONST')) { do { if (this.c.k !== 'str') throw new Fail(this.c.at, 'expected text'); this.i++; } while (this.eat(',')); } else this.type();
      this.need(';');
    }
  }
  params() { this.need('('); if (this.eat(')')) return; do { this.eat('VAR'); this.name(); this.number(); this.need(':'); this.type(); } while (this.eat(';')); this.need(')'); }
  block() { this.need('BEGIN'); this.statements('END'); this.need('END'); }
  code() {
    this.varSection();
    for (;;) {
      if (this.is('BEGIN')) { this.block(); this.need('.'); if (this.c.k !== 'end') throw new Fail(this.c.at, 'text after END.'); return; }
      while (this.eat('[')) { this.name(); if (this.eat('(')) { while (!this.is(')')) this.i++; this.need(')'); } this.need(']'); }
      this.eat('LOCAL');
      if (this.eat('EVENT')) { this.name(); this.number(); this.need('::'); this.name(); this.number(); this.params(); }
      else { this.need('PROCEDURE'); this.name(); if (this.is('@')) this.number(); this.params(); if (!this.is(';')) { if (!this.is(':')) { this.name(); if (this.is('@')) this.number(); } this.need(':'); this.type(); } }
      this.need(';'); this.varSection(); this.block(); this.need(';'); count.functions++;
    }
  }
}

if (import.meta.main) {
const walk = (d: string): string[] => readdirSync(d).flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : /\.(txt|cal)$/i.test(n) ? [p] : []; });
let failed = 0;
for (const f of process.argv.slice(2).flatMap(walk)) {
  const s = readFileSync(f, 'latin1').replace(/\r/g, '');
  if (!/^OBJECT \w+ \d+ /.test(s)) continue;
  count.files++;
  const parts: [number, number, 'code' | 'trigger'][] = [];
  const code = s.search(/^ {2}CODE\n {2}\{$/m);
  if (code >= 0) { const end = s.indexOf('\n  }', code + 8); parts.push([code + 10, end, 'code']); }
  for (const m of s.slice(0, code < 0 ? undefined : code).matchAll(/(?:^|;)\s*(?:(?:Import|Export)::)?On\w+=(?=(?:VAR|BEGIN)\s*$)/gm)) parts.push([m.index + m[0].length, code < 0 ? s.length : code, 'trigger']);
  for (const [from, to, kind] of parts) {
    try {
      if (kind === 'code') new Parser(s, from, to).code();
      else {
        // The body ends at the END matching its BEGIN; try each candidate, because blank lines occur inside bodies.
        const candidate = /\bEND\b/g; candidate.lastIndex = from; let last: unknown;
        for (let e = candidate.exec(s); e && e.index < to; e = candidate.exec(s)) {
          const before = { ...count };
          try { const p = new Parser(s, from, e.index + 3); p.varSection(); p.block(); if (p.c.k !== 'end') throw new Fail(p.c.at, 'text after END'); last = undefined; break; }
          catch (x) { Object.assign(count, before); last ??= x; }
        }
        if (last) throw last; count.triggers++;
      }
    } catch (e) { if (!(e instanceof Fail)) throw e; failed++; console.log(`${f}:${s.slice(0, e.at).split('\n').length}: ${e.message} | ${s.slice(s.lastIndexOf('\n', e.at - 1) + 1, s.indexOf('\n', e.at)).trim().slice(0, 110)}`); }
  }
}
console.log(JSON.stringify(count), 'failures:', failed);
}
