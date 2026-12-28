// F-HL-1: the colour grammar is a second, simpler reading of the file. It must agree with the parser on comments, texts and keywords.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import oniguruma from 'vscode-oniguruma';
import textmate from 'vscode-textmate';
import { beforeAll, expect, test } from 'vitest';
import { CalDocument, K, Lines, decode, detectEncoding } from '../src/index.ts';
import { walk } from './shape.ts';

let grammar: textmate.IGrammar;
beforeAll(async () => {
  await oniguruma.loadWASM(
    readFileSync(createRequire(import.meta.url).resolve('vscode-oniguruma/release/onig.wasm')).buffer as ArrayBuffer,
  );
  const registry = new textmate.Registry({
    onigLib: Promise.resolve({
      createOnigScanner: (p) => new oniguruma.OnigScanner(p),
      createOnigString: (s) => new oniguruma.OnigString(s),
    }),
    loadGrammar: async (name) =>
      name === 'source.cal'
        ? textmate.parseRawGrammar(readFileSync('packages/client/syntaxes/cal.tmLanguage.json', 'utf8'), 'cal.json')
        : ({ scopeName: name, patterns: [], repository: {} } as never),
  });
  grammar = (await registry.loadGrammar('source.cal'))!;
});
/** The scopes at each character that starts a token. */
function scopes(text: string) {
  const at: { start: number; end: number; scopes: string }[] = [];
  let state = textmate.INITIAL;
  let offset = 0;
  for (const line of text.split(/(?<=\r\n|\n|\r(?!\n))/)) {
    const bare = line.replace(/[\r\n]+$/, '');
    const r = grammar.tokenizeLine(bare, state);
    state = r.ruleStack;
    for (const t of r.tokens) {
      at.push({ start: offset + t.startIndex, end: offset + t.endIndex, scopes: t.scopes.join(' ') });
    }
    offset += line.length;
  }
  return at;
}
function disagreements(text: string): string[] {
  const doc = new CalDocument(text);
  const lines = new Lines(text);
  const found: string[] = [];
  const marks = scopes(text);
  let i = 0;
  for (const p of walk(doc)) {
    if (p.node.children || !p.node.width || p.node.kind === K.Whitespace) {
      continue;
    }
    while (i + 1 < marks.length && marks[i].end <= p.start) {
      i++;
    }
    const s = marks[i].scopes;
    const { kind } = p.node;
    const comment = /\bcomment\.(line\.double|block)/.test(s);
    const keyword = /keyword\.control\.cal|keyword\.operator\.word|storage\.modifier/.test(s);
    const wrong =
      kind === K.LineComment || kind === K.BlockComment
        ? !comment
        : kind === K.String
          ? !s.includes('string.quoted')
          : kind >= K.And && kind <= K.Xor
            ? !/keyword|storage|constant\.language|formula/.test(s)
            : kind === K.Text || kind === K.Column || kind === K.Name || kind === K.ObjectName || kind === K.LangCode
              ? comment || keyword || s.includes('string.quoted')
              : comment;
    if (wrong) {
      found.push(
        `${lines.position(p.start).line + 1}: ${JSON.stringify(doc.slice(p).slice(0, 40))} is ${s.replace(/source\.cal ?/, '')}`,
      );
    }
  }
  return found;
}
const read = (f: string) => {
  const b = new Uint8Array(readFileSync(f));
  return decode(b, detectEncoding(b).encoding);
};
const list = (d: string): string[] =>
  existsSync(d)
    ? readdirSync(d, { withFileTypes: true, recursive: true })
        .filter((e) => e.isFile() && /\.txt$/i.test(e.name))
        .map((e) => join(e.parentPath, e.name))
    : [];

test('agrees with the parser on the conformance cases', () => {
  const wrong: string[] = [];
  for (const f of list('conformance')) {
    const text = read(f);
    if (new CalDocument(text).problems().length || /LEX-042|FMT-013|FMT-023|LEX-032-long|DCL-013/.test(f)) {
      continue; // broken on purpose, or beyond a line-based grammar
    }
    wrong.push(...disagreements(text).map((d) => `${f} ${d}`));
  }
  expect(wrong).toEqual([]);
});
test.runIf(existsSync('corpus/cal-open-library'))('agrees with the parser on cal-open-library', () => {
  const wrong = list('corpus/cal-open-library')
    .filter((f) => read(f).length < 60000)
    .flatMap((f) => disagreements(read(f)).map((d) => `${f} ${d}`));
  expect(wrong.slice(0, 40)).toEqual([]);
});
