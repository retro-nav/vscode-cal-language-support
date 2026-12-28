// C17: with the cursor before each name in real C/AL, that name is among the proposals. Prints numbers, and with NAMES=1 what is missing. Folders are arguments.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  type Binding,
  CalDocument,
  K,
  Meanings,
  type ObjectDeclaration,
  type Placed,
  type PropertyAt,
  type ValueOffer,
  type Workspace,
  childrenOf,
  completion,
  declarations,
  decode,
  detectEncoding,
  fold,
  looksLikeCal,
  propertyAt,
  propertyNames,
  unquoted,
  valueOffer,
} from './src/index.ts';

/** Reading a value again costs time, so of large folders only one in so many is asked. */
const EVERY = Number(process.env.EVERY ?? 1);
const SHOWS_NAMES = !!process.env.NAMES;
const ONLY_VALUES = process.env.ONLY === 'values';
/** Our own cases put some properties where C/SIDE does not, so only these count as errors. */
const REAL_EXPORTS = 'corpus/cal-open-library';
const MOST_KINDS_SHOWN = 60;

interface SourceFile {
  file: string;
  doc: CalDocument;
}
type PropertyValue = PropertyAt & { is: 'value' };

const calFiles = (path: string): string[] => {
  if (statSync(path).isDirectory()) {
    return readdirSync(path).flatMap((name) => calFiles(join(path, name)));
  }
  return /\.(txt|cal|nav)$/i.test(path) ? [path] : [];
};

function readSources(roots: string[]): SourceFile[] {
  return roots.flatMap(calFiles).flatMap((file) => {
    const bytes = readFileSync(file);
    const text = decode(bytes, detectEncoding(bytes).encoding);
    return looksLikeCal(text) ? [{ file, doc: new CalDocument(text) }] : [];
  });
}

function workspaceOf(sources: SourceFile[]): Workspace {
  const byId = new Map<string, ObjectDeclaration>();
  const byName = new Map<string, ObjectDeclaration>();
  for (const object of sources.flatMap(({ doc }) => declarations(doc))) {
    byId.set(`${object.type} ${object.id}`, object);
    byName.set(`${object.type} ${fold(object.name)}`, object);
  }
  return {
    object: (type, id) => byId.get(`${type} ${id}`),
    named: (type, name) => byName.get(`${type} ${fold(name)}`),
  };
}

const VALUE_NAMES = new Set<Binding['meaning']['is']>(['field', 'option', 'object', 'variable']);
const NOT_OFFERED_IN_CODE = new Set<Binding['meaning']['is']>(['unknown', 'no member', 'object']);
/** Formulas and relations, in which an object is written by its name alone. */
const PROPERTIES_WITH_TABLE_NAMES = new Set(['CalcFormula', 'TableRelation']);

function isOffered({ meaning }: Binding, written: string, offer: ValueOffer | undefined): boolean {
  switch (meaning.is) {
    case 'field':
      return !!offer?.fields?.fields.some((field) => field === meaning.field || field.id === meaning.field.id);
    case 'option':
      return !!offer?.values.some((value) => fold(value.trim()) === written);
    case 'object':
      return !!offer?.objects?.types.includes(meaning.type);
    case 'variable':
      return !!offer?.records?.some((record) => fold(record) === fold(meaning.variable.name));
    default:
      return false;
  }
}

/** Counts what is offered over all files. */
class CompletionCheck {
  private readonly workspace: Workspace;
  private readonly missesByKind = new Map<string, number>();
  private readonly namesByPlace = new Map<string, number>();
  private readonly properties = { asked: 0, missingInExports: 0 };
  private readonly values = { asked: 0, missing: 0, wrongRange: 0, slowest: 0 };
  private readonly names = { asked: 0, missing: 0, slowest: 0 };

  constructor(workspace: Workspace) {
    this.workspace = workspace;
  }

  check(source: SourceFile) {
    const meanings = new Meanings(source.doc, this.workspace);
    this.checkProperties(source, { node: source.doc.root, start: 0 });
    this.checkValues(source, meanings);
    if (!ONLY_VALUES) {
      this.checkCode(source, meanings);
    }
  }

  isPassed(): boolean {
    const { names, values, properties } = this;
    const isAsked = names.asked > 0 || !!process.env.ONLY;
    return isAsked && !names.missing && !values.missing && !values.wrongRange && !properties.missingInExports;
  }

  print(files: number) {
    const misses = [...this.missesByKind].sort((a, b) => b[1] - a[1]);
    for (const [kind, count] of misses.slice(0, MOST_KINDS_SHOWN)) {
      console.log(`${count} × ${kind}`);
    }
    console.log(
      JSON.stringify({
        properties: this.properties.asked,
        'not offered': misses.reduce((sum, [, count]) => sum + count, 0),
        values: this.values.asked,
        unoffered: this.values.missing,
        'wrong range': this.values.wrongRange,
        'slowest value': `${this.values.slowest.toFixed(0)} ms`,
      }),
    );
    console.log(
      JSON.stringify({
        files,
        asked: this.names.asked,
        missing: this.names.missing,
        slowest: `${this.names.slowest.toFixed(0)} ms`,
        ...Object.fromEntries(this.namesByPlace),
      }),
    );
  }

  private miss(source: SourceFile, offset: number, kind: string) {
    this.missesByKind.set(kind, (this.missesByKind.get(kind) ?? 0) + 1);
    this.show(source, offset, kind);
  }
  private show({ file, doc }: SourceFile, offset: number, text: string) {
    if (SHOWS_NAMES) {
      const line = doc.text.slice(0, offset).split(/\r\n|\r|\n/).length;
      console.log(`${file}:${line} ${text}`);
    }
  }

  /** F-CMP-5: every property that stands in an export is offered at its place. */
  private checkProperties(source: SourceFile, place: Placed) {
    for (const child of childrenOf(place)) {
      // The actions of a page are the value of `ActionList`.
      if (child.node.children) {
        this.checkProperties(source, child);
      }
      if (child.node.kind === K.Property) {
        this.checkProperty(source, child);
      }
    }
  }
  private checkProperty(source: SourceFile, property: Placed) {
    const at = propertyAt(source.doc, property.start + 1);
    if (!at) {
      return;
    }
    this.properties.asked++;
    const [nameAt] = childrenOf(property);
    const name = source.doc.slice(nameAt);
    const { properties, triggers } = propertyNames(at);
    if ([...properties, ...triggers].some((offered) => offered.name === name)) {
      return;
    }
    this.miss(source, property.start, `${at.element}: ${name}`);
    if (source.file.startsWith(REAL_EXPORTS)) {
      this.properties.missingInExports++;
    }
  }

  /** Every name in formulas, views and links, which the parser knows, is offered where it begins. */
  private checkValues(source: SourceFile, meanings: Meanings) {
    for (const name of meanings.between(0, source.doc.text.length)) {
      const { meaning } = name;
      const isKnown = VALUE_NAMES.has(meaning.is) && (meaning.is !== 'object' || !!meaning.object);
      if (name.declares || !isKnown || meanings.codeAt(name.start)) {
        continue;
      }
      const at = propertyAt(source.doc, name.start);
      if (at?.is !== 'value') {
        continue;
      }
      const isSkipped = this.values.asked % EVERY !== 0;
      this.values.asked++;
      if (!isSkipped) {
        const [part] = meanings.parts(name.start, name.start);
        this.checkValue(source, name, at, part.declared);
      }
    }
  }
  private checkValue(source: SourceFile, name: Binding, at: PropertyValue, declared: ObjectDeclaration) {
    const { doc } = source;
    const started = performance.now();
    const offer = valueOffer(doc, name.start, at, { workspace: this.workspace, declared });
    this.values.slowest = Math.max(this.values.slowest, performance.now() - started);
    const written = fold(unquoted(doc.text.slice(name.start, name.end)).trim());
    if (!isOffered(name, written, offer)) {
      this.values.missing++;
      this.miss(source, name.start, `value of ${at.property}: ${name.meaning.is}`);
      return;
    }
    if (written && (name.meaning.is !== 'object' || PROPERTIES_WITH_TABLE_NAMES.has(at.property))) {
      this.checkRange(source, name, at.property, declared);
    }
  }
  /** Whoever chooses the name that stands there changes nothing, wherever the cursor is in it. */
  private checkRange(source: SourceFile, name: Binding, property: string, declared: ObjectDeclaration) {
    const { doc } = source;
    const middle = name.start + Math.ceil((name.end - name.start) / 2);
    for (const cursor of [name.start, middle, name.end]) {
      const at = propertyAt(doc, cursor);
      const offer =
        at?.is === 'value' ? valueOffer(doc, cursor, at, { workspace: this.workspace, declared }) : undefined;
      if (offer?.start === name.start && offer.end === name.end) {
        continue;
      }
      this.values.wrongRange++;
      const replaced = offer ? JSON.stringify(doc.text.slice(offer.start, offer.end)) : 'nothing';
      const written = JSON.stringify(doc.text.slice(name.start, name.end));
      const detail = SHOWS_NAMES ? `${written} at ${cursor - name.start}: ${replaced}` : '';
      this.miss(source, name.start, `range in ${property}: ${name.meaning.is} ${detail}`);
    }
  }

  private checkCode(source: SourceFile, meanings: Meanings) {
    const { text } = source.doc;
    for (const name of meanings.between(0, text.length)) {
      const written = text.slice(name.start, name.end);
      if (isAskedInCode(name, written) && meanings.codeAt(name.start)) {
        this.checkName(source, meanings, name, written);
      }
    }
  }
  private checkName(source: SourceFile, meanings: Meanings, name: Binding, written: string) {
    this.names.asked++;
    const started = performance.now();
    const found = completion(source.doc, meanings, this.workspace, name.start);
    this.names.slowest = Math.max(this.names.slowest, performance.now() - started);
    if (found) {
      this.namesByPlace.set(found.after, (this.namesByPlace.get(found.after) ?? 0) + 1);
    }
    const wanted = fold(unquoted(written).trim());
    if (found?.names.some((offered) => fold(offered.name.trim()) === wanted)) {
      return;
    }
    // `Boat.SETRANGE(Boat."No.",…)`: the record again, before its field. F-CMP-4 offers the fields.
    if (found?.after === 'argument' && source.doc.text[name.end] === '.') {
      return;
    }
    this.names.missing++;
    const result = found ? `after ${found.after}, ${found.names.length} names` : 'no proposals';
    this.show(source, name.start, `${written} (${name.meaning.is}, ${result})`);
  }
}

/** What is known, and what the place itself does not offer: numbers, and objects by name, which the server lists. */
function isAskedInCode({ declares, meaning }: Binding, written: string): boolean {
  const isBreakStatement = meaning.is === 'word' && /^BREAK$/i.test(written);
  return !declares && !NOT_OFFERED_IN_CODE.has(meaning.is) && !/^\d/.test(written) && !isBreakStatement;
}

const sources = readSources(process.argv.slice(2));
const check = new CompletionCheck(workspaceOf(sources));
for (const source of sources) {
  check.check(source);
}
check.print(sources.length);
process.exit(check.isPassed() ? 0 : 1);
