// Runs every case in conformance/. The format is described in conformance/README.md.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  CalDocument,
  Lines,
  SyntaxKind,
  type Binding,
  type Meaning,
  type ObjectDeclaration,
  type Placed,
  type Workspace,
  ExpressionTypes,
  Meanings,
  bindings,
  childrenOf,
  declarations,
  decode,
  detectEncoding,
  encode,
  foldCase,
  folds,
  kindName,
  everyRule,
  lookOf,
  outline,
  problemsToReport,
  semanticProblems,
  textConstant,
  typeProblems,
} from '../src/index.ts';
import { endOf } from '../src/document/place-queries.ts';
import { outlineLines, shape, walk } from './shape.ts';

interface Expected {
  assumes?: string;
  encoding?: string;
  problems?: string[];
  gaps?: number;
  shapes?: Record<string, string>;
  nodes?: string[];
  absent?: string[];
  outline?: string[];
  folds?: string[];
  constants?: Record<string, string[]>;
  rename?: { from: string; to: string };
  names?: Record<string, string[]>;
  writes?: Record<string, string[]>;
  uses?: Record<string, number[]>;
  semantic?: string[];
  shown?: string[];
  faded?: string[];
  languages?: string[];
  types?: Record<string, string>;
  impossible?: string[];
}
const KEYS = new Set([
  'assumes',
  'encoding',
  'problems',
  'gaps',
  'shapes',
  'nodes',
  'absent',
  'outline',
  'folds',
  'constants',
  'names',
  'writes',
  'uses',
  'rename',
  'semantic',
  'shown',
  'faded',
  'languages',
  'types',
  'impossible',
]);

/** What a name means, in the words of conformance/README.md. */
function inWords(meaning: Meaning): string {
  switch (meaning.is) {
    case 'variable': {
      const { scope, name, byReference } = meaning.variable;
      return `${scope === 'parameter' && byReference ? 'VAR ' : ''}${scope} ${name}`;
    }
    case 'field':
      return `field ${meaning.table.name}.${meaning.field.name}`;
    case 'function':
      return `function ${meaning.object.name}.${meaning.function.name}`;
    case 'platform function':
      return `platform ${meaning.function.name}`;
    case 'option':
      return `option ${meaning.name}=${meaning.ordinal}`;
    case 'object':
      return `object ${meaning.type} ${meaning.object?.id ?? '?'}`;
    case 'column':
      return `${meaning.label ? 'label' : 'column'} ${meaning.name}`;
    case 'control':
      return `control ${meaning.name}`;
    case 'trigger event':
      return `event ${meaning.type}.${meaning.event.name}`;
    case 'unknown':
      return `unknown ${meaning.why}`;
    case 'no member':
      return 'nothing';
    case 'word':
      return meaning.is;
  }
}
function bindingInWords({ meaning, hides, unsure, declares }: Binding): string {
  const words = [`${declares ? 'declares ' : ''}${inWords(meaning)}`];
  if (hides) {
    words.push(`hides ${inWords(hides.meaning)}`);
  }
  if (unsure) {
    words.push('unsure');
  }
  return words.join(', ');
}

const workspaceOf = (objects: ObjectDeclaration[]): Workspace => ({
  object: (type, id) => objects.find((object) => object.type === type && object.id === id),
  named: (type, name) => objects.find((object) => object.type === type && foldCase(object.name) === foldCase(name)),
  isDoubled: ({ type, id }) => objects.filter((object) => object.type === type && object.id === id).length > 1,
});

/** One case, read by the parser. */
class Case {
  readonly bytes: Uint8Array;
  readonly expected: Expected;
  readonly encoding: string;
  readonly text: string;
  readonly doc: CalDocument;
  readonly lines: Lines;
  readonly places: Placed[];

  constructor(folder: string) {
    this.bytes = new Uint8Array(readFileSync(join(folder, 'input.txt')));
    this.expected = JSON.parse(readFileSync(join(folder, 'expected.json'), 'utf8'));
    this.encoding = detectEncoding(this.bytes).encoding;
    this.text = decode(this.bytes, this.encoding);
    this.doc = new CalDocument(this.text);
    this.lines = new Lines(this.text);
    this.places = [...walk(this.doc)];
  }
  /** Counted from 1. */
  lineOf(at: number): number {
    return this.lines.position(at).line + 1;
  }
  /** The numbers of the lines that hold this and nothing else. */
  linesThatAre(source: string): number[] {
    const found = this.text.split(/\r\n|\r|\n/).flatMap((line, i) => (line.trim() === source ? [i + 1] : []));
    expect(found.length, `missing: ${source}`).toBeGreaterThan(0);
    return found;
  }

  checkFormat() {
    for (const key of Object.keys(this.expected)) {
      expect(KEYS, `unknown key ${key}`).toContain(key);
    }
  }
  checkEncoding() {
    if (this.expected.encoding) {
      expect(this.encoding).toBe(this.expected.encoding);
    }
    expect(encode(this.text, this.encoding)).toEqual(this.bytes);
  }
  checkProblems() {
    const { doc, expected } = this;
    expect(doc.root.width).toBe(this.text.length);
    expect(doc.problems().map(({ start, code }) => `${this.lineOf(start)} ${code}`)).toEqual(expected.problems ?? []);
    expect(doc.gaps()).toBe(expected.gaps ?? 0);
  }
  checkShapes() {
    for (const [source, wanted] of Object.entries(this.expected.shapes ?? {})) {
      // Everywhere this source stands; where several nodes cover exactly it, the outermost.
      const found = this.places
        .filter((place) => place.node.children && this.doc.slice(place) === source)
        .filter((place, i, same) => place.start !== same[i - 1]?.start);
      expect(found.length, `missing: ${source}`).toBeGreaterThan(0);
      for (const place of found) {
        expect(shape(this.doc, place), source).toBe(wanted);
      }
    }
  }
  checkNodes() {
    const nodes = new Set(this.places.map((place) => `${kindName(place.node.kind)} ${this.doc.slice(place)}`));
    for (const wanted of this.expected.nodes ?? []) {
      expect(nodes.has(wanted), `missing: ${wanted}`).toBe(true);
    }
    for (const unwanted of this.expected.absent ?? []) {
      const isKind = !unwanted.includes(' ');
      const found = [...nodes].filter((node) => node === unwanted || (isKind && node.startsWith(`${unwanted} `)));
      expect(found).toEqual([]);
    }
  }
  checkOutline() {
    if (this.expected.outline) {
      expect(outlineLines(outline(this.doc))).toEqual(this.expected.outline);
    }
  }
  checkFolds() {
    if (!this.expected.folds) {
      return;
    }
    const found = folds(this.doc, this.lines).map(
      ({ start, end, kind }) => `${start + 1}-${end + 1}${kind ? ` ${kind}` : ''}`,
    );
    for (const fold of this.expected.folds) {
      expect(found).toContain(fold);
    }
  }
  checkConstants() {
    const { doc } = this;
    for (const [name, wanted] of Object.entries(this.expected.constants ?? {})) {
      const declared = this.places.find(
        (place) => place.node.kind === SyntaxKind.VarDecl && doc.slice(place).startsWith(`${name}@`),
      );
      const constant = declared && [...childrenOf(declared)].find(({ node }) => node.kind === SyntaxKind.TextConst);
      const texts = constant && textConstant(doc, constant).map(({ language, text }) => `${language}=${text}`);
      expect(texts, name).toEqual(wanted);
    }
  }

  checkBindings() {
    const { names, writes, uses } = this.expected;
    if (!names && !writes && !uses) {
      return;
    }
    const found = this.bindings();
    const onLine = Map.groupBy(found, ({ start }) => this.lineOf(start));
    for (const [source, wanted] of Object.entries(names ?? {})) {
      for (const line of this.linesThatAre(source)) {
        const inOrder = (onLine.get(line) ?? []).sort((a, b) => a.start - b.start);
        expect(inOrder.map(bindingInWords), source).toEqual(wanted);
      }
    }
    for (const [name, wanted] of Object.entries(uses ?? {})) {
      const lines = found
        .filter(({ declares, meaning }) => !declares && inWords(meaning) === name)
        .map(({ start }) => this.lineOf(start));
      expect(
        lines.sort((a, b) => a - b),
        name,
      ).toEqual(wanted);
    }
    for (const [source, wanted] of Object.entries(writes ?? {})) {
      for (const line of this.linesThatAre(source)) {
        const written = (onLine.get(line) ?? []).filter((binding) => binding.writes);
        expect(
          written.map(({ start, end }) => this.text.slice(start, end)),
          source,
        ).toEqual(wanted);
      }
    }
  }
  checkSemanticProblems() {
    const { doc, text, expected } = this;
    if (!expected.semantic) {
      return;
    }
    const found = [...semanticProblems(new Meanings(doc, workspaceOf(declarations(doc))))]
      .sort((a, b) => a.start - b.start)
      .map(({ code, start, end }) => `${this.lineOf(start)} ${code} ${text.slice(start, end)}`);
    expect(found).toEqual(expected.semantic);
  }
  /** What the user sees beside the errors of syntax. */
  checkShownProblems() {
    const { doc, text, expected } = this;
    if (!expected.shown && !expected.faded) {
      return;
    }
    const all = [
      ...problemsToReport(doc, new Meanings(doc, workspaceOf(declarations(doc))), {
        rules: everyRule,
        languages: expected.languages,
      }),
    ].flat();
    const inWords = (problems: typeof all) =>
      problems
        .sort((a, b) => a.start - b.start)
        .map(({ code, start, end }) => `${this.lineOf(start)} ${code} ${text.slice(start, end)}`);
    expect(inWords(all.filter(({ code }) => lookOf(code) !== 'faded'))).toEqual(expected.shown ?? []);
    if (expected.faded) {
      expect(inWords(all.filter(({ code }) => lookOf(code) === 'faded'))).toEqual(expected.faded);
    }
  }
  /** The types of expressions, and what does not go together. */
  checkTypes() {
    const { doc, text, expected } = this;
    if (!expected.types && !expected.impossible) {
      return;
    }
    const found: string[] = [];
    const typesOf = new Map<string, Set<string>>();
    for (const { place, names } of new Meanings(doc, workspaceOf(declarations(doc))).code()) {
      const types = new ExpressionTypes(text, names);
      for (const { code, start, end } of typeProblems(place, types)) {
        found.push(`${this.lineOf(start)} ${code} ${text.slice(start, end)}`);
      }
      for (const part of this.places.filter(
        ({ start, node }) => start >= place.start && start + node.width <= endOf(place),
      )) {
        const source = doc.slice(part);
        typesOf.set(source, (typesOf.get(source) ?? new Set()).add(types.of(part).kind));
      }
    }
    for (const [source, wanted] of Object.entries(expected.types ?? {})) {
      expect([...(typesOf.get(source) ?? [])], source).toEqual([wanted]);
    }
    expect(found).toEqual(expected.impossible ?? []);
  }
  private bindings(): Binding[] {
    const { doc } = this;
    const objects = declarations(doc);
    const workspace = workspaceOf(objects);
    return [...childrenOf({ node: doc.root, start: 0 })]
      .filter(({ node }) => node.kind === SyntaxKind.ObjectDecl)
      .flatMap((place, i) => bindings(doc, place, objects[i], workspace));
  }

  /** An edit changes these characters and no others (FMT-060). */
  checkRename() {
    if (!this.expected.rename) {
      return;
    }
    const { bytes, text, doc } = this;
    const { from, to } = this.expected.rename;
    const start = text.indexOf(from);
    const end = start + from.length;
    doc.edit({ start, end, text: to });
    const encoded = (part: string) => [...(encode(part, this.encoding) as Uint8Array)];
    expect(encoded(doc.text)).toEqual([
      ...bytes.slice(0, encoded(text.slice(0, start)).length),
      ...encoded(to),
      ...bytes.slice(bytes.length - encoded(text.slice(end)).length),
    ]);
  }
}

const ROOT = 'conformance';
const cases = readdirSync(ROOT, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .flatMap((entry) => readdirSync(join(ROOT, entry.name)).map((name) => join(ROOT, entry.name, name)));

describe('conformance', () => {
  test('there are cases', () => expect(cases.length).toBeGreaterThan(0));
  test.each(cases)('%s', (folder) => {
    const example = new Case(folder);
    example.checkFormat();
    example.checkEncoding();
    example.checkProblems();
    example.checkShapes();
    example.checkNodes();
    example.checkOutline();
    example.checkFolds();
    example.checkConstants();
    example.checkBindings();
    example.checkSemanticProblems();
    example.checkShownProblems();
    example.checkTypes();
    example.checkRename();
  });
});
