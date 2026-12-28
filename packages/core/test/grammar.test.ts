// F-HL-1: the colour grammar is a second, simpler reading of the file. It must agree with the parser on comments, texts and keywords.
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import oniguruma from 'vscode-oniguruma';
import textmate from 'vscode-textmate';
import { beforeAll, expect, test } from 'vitest';
import { CalDocument, SyntaxKind, Lines, isReservedWord } from '../src/index.ts';
import { walk } from './shape.ts';
import { listSources, readSource } from './sources.ts';

let grammar: textmate.IGrammar;
beforeAll(async () => {
  await oniguruma.loadWASM(
    readFileSync(createRequire(import.meta.url).resolve('vscode-oniguruma/release/onig.wasm')).buffer as ArrayBuffer,
  );
  const registry = new textmate.Registry({
    onigLib: Promise.resolve({
      createOnigScanner: (patterns) => new oniguruma.OnigScanner(patterns),
      createOnigString: (text) => new oniguruma.OnigString(text),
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
  const marks: { end: number; scopes: string }[] = [];
  let state = textmate.INITIAL;
  let offset = 0;
  for (const line of text.split(/(?<=\r\n|\n|\r(?!\n))/)) {
    const result = grammar.tokenizeLine(line.replace(/[\r\n]+$/, ''), state);
    state = result.ruleStack;
    for (const token of result.tokens) {
      marks.push({ end: offset + token.endIndex, scopes: token.scopes.join(' ') });
    }
    offset += line.length;
  }
  return marks;
}

const NAMES_AND_TEXTS = new Set<number>([
  SyntaxKind.Text,
  SyntaxKind.Column,
  SyntaxKind.Name,
  SyntaxKind.ObjectName,
  SyntaxKind.LangCode,
]);
/** Does the parser read a token of this kind where the grammar has given these scopes? */
function agrees(kind: number, scopes: string): boolean {
  const isComment = /\bcomment\.(line\.double|block)/.test(scopes);
  if (kind === SyntaxKind.LineComment || kind === SyntaxKind.BlockComment) {
    return isComment;
  }
  if (kind === SyntaxKind.String) {
    return scopes.includes('string.quoted');
  }
  if (isReservedWord(kind)) {
    return /keyword|storage|constant\.language|formula/.test(scopes);
  }
  if (NAMES_AND_TEXTS.has(kind)) {
    const isKeyword = /keyword\.control\.cal|keyword\.operator\.word|storage\.modifier/.test(scopes);
    return !isComment && !isKeyword && !scopes.includes('string.quoted');
  }
  return !isComment;
}
function disagreements(text: string): string[] {
  const doc = new CalDocument(text);
  const lines = new Lines(text);
  const marks = scopes(text);
  const found: string[] = [];
  let i = 0;
  for (const place of walk(doc)) {
    const { kind, width, children } = place.node;
    if (children || !width || kind === SyntaxKind.Whitespace) {
      continue;
    }
    while (i + 1 < marks.length && marks[i].end <= place.start) {
      i++;
    }
    if (!agrees(kind, marks[i].scopes)) {
      const line = lines.position(place.start).line + 1;
      const what = JSON.stringify(doc.slice(place).slice(0, 40));
      found.push(`${line}: ${what} is ${marks[i].scopes.replace(/source\.cal ?/, '')}`);
    }
  }
  return found;
}

/** Broken on purpose, or beyond a line-based grammar. */
const BEYOND_GRAMMAR = /LEX-042|FMT-013|FMT-023|LEX-032-long|DCL-013/;

test('agrees with the parser on the conformance cases', () => {
  const wrong: string[] = [];
  for (const file of listSources('conformance')) {
    const text = readSource(file);
    if (BEYOND_GRAMMAR.test(file) || new CalDocument(text).problems().length) {
      continue;
    }
    wrong.push(...disagreements(text).map((what) => `${file} ${what}`));
  }
  expect(wrong).toEqual([]);
});
test.runIf(existsSync('corpus/cal-open-library'))('agrees with the parser on cal-open-library', () => {
  const wrong = listSources('corpus/cal-open-library')
    .map((file) => ({ file, text: readSource(file) }))
    .filter(({ text }) => text.length < 60000)
    .flatMap(({ file, text }) => disagreements(text).map((what) => `${file} ${what}`));
  expect(wrong.slice(0, 40)).toEqual([]);
});
