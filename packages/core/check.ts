// Runs the parser over real C/AL. Usage: node check.ts <text|listing> <folder>
// `text`: exports. `listing`: code without declarations, each part below a header line at column 1.
import { readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { type Green, K, Parser, decode, detectEncoding, isTrivia, kindName, problems } from './src/index.ts';

const MAX_SHOWN = 25;
const LONGEST_LINE = 130;
const EXPORT_NAME = /\.(txt|cal|nav)$/i;
const LISTING_NAME = /\.code$/;
const BYTE_ORDER_MARK = /^\uFEFF/;
const OBJECT_HEADER = /^\uFEFF?\s*OBJECT /;
const LISTING_HEADER = /^(?=\S)[^\n]*\n?/gm;
/** What the parser takes for space. */
const SPACE = /[\x00-\x20\ufeff]/g;

/** A piece of a file with the place where it begins. */
interface Source {
  file: string;
  whole: string;
  text: string;
  start: number;
}

/** Reads statements up to the end, past everything that belongs to none. */
class Listing extends Parser {
  listing(): Green {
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

class Check {
  readonly totals = { files: 0, chars: 0, nodes: 0, problems: 0, gaps: 0, badTrivia: 0, badWidth: 0 };
  readonly kinds: Record<string, number> = {};
  milliseconds = 0;
  private shown = 0;

  get isPassed(): boolean {
    const { files, problems, gaps, badTrivia, badWidth } = this.totals;
    return files > 0 && !problems && !gaps && !badTrivia && !badWidth;
  }

  export(path: string) {
    const bytes = new Uint8Array(readFileSync(path));
    const text = decode(bytes, detectEncoding(bytes).encoding);
    if (!OBJECT_HEADER.test(text)) {
      return;
    }
    this.totals.files++;
    const root = this.timed(() => new Parser(text).document());
    this.tree(root, { file: basename(path), whole: text, text, start: 0 });
  }
  listing(path: string) {
    const whole = readFileSync(path, 'utf8').replace(BYTE_ORDER_MARK, '');
    this.totals.files++;
    const headers = [...whole.matchAll(LISTING_HEADER)];
    for (const [i, header] of headers.entries()) {
      const start = header.index + header[0].length;
      const text = whole.slice(start, headers[i + 1]?.index);
      if (text.trim()) {
        const root = this.timed(() => new Listing(text).listing());
        this.tree(root, { file: basename(path), whole, text, start });
      }
    }
  }
  private timed(parse: () => Green): Green {
    const started = performance.now();
    const root = parse();
    this.milliseconds += performance.now() - started;
    return root;
  }

  private tree(root: Green, source: Source) {
    this.totals.chars += source.text.length;
    if (root.width !== source.text.length) {
      this.totals.badWidth++;
      console.log(`WIDTH ${source.file}: ${root.width} of ${source.text.length}`);
    }
    const waiting: [Green, number][] = [[root, 0]];
    for (let next = waiting.pop(); next; next = waiting.pop()) {
      const [node, start] = next;
      this.node(node, start, source);
      let at = start;
      for (const child of node.children ?? []) {
        if (child.children || isTrivia(child.kind)) {
          waiting.push([child, at]);
        } else {
          this.count(child);
        }
        at += child.width;
      }
    }
  }
  private node(node: Green, start: number, source: Source) {
    this.totals.nodes++;
    this.count(node);
    if (
      node.kind === K.Whitespace &&
      source.text
        .slice(start, start + node.width)
        .replace(SPACE, '')
        .trim()
    ) {
      this.totals.badTrivia++;
      this.show('TRIVIA', source, start);
    }
    if (node.kind === K.NotUnderstood) {
      this.totals.gaps++;
      this.show('GAP', source, start);
    }
    for (const { code, detail, at } of node.problems ?? []) {
      if (!problems[code]) {
        throw new Error(`Unknown problem ${code}`);
      }
      this.totals.problems++;
      this.show(`${code} ${detail ?? ''}`, source, start + at);
    }
  }
  private count({ kind }: Green) {
    const name = kindName(kind);
    this.kinds[name] = (this.kinds[name] ?? 0) + 1;
  }
  private show(what: string, { file, whole, start }: Source, at: number) {
    if (this.shown++ >= MAX_SHOWN) {
      return;
    }
    const place = start + at;
    const lineStart = whole.lastIndexOf('\n', place - 1) + 1;
    const lineNumber = whole.slice(0, place).split('\n').length;
    const [line] = whole.slice(lineStart, lineStart + LONGEST_LINE).split(/[\r\n]/);
    console.log(`${what} ${file}:${lineNumber} | ${line.trim()}`);
  }
}

const filesIn = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));

const [mode, folder] = process.argv.slice(2);
if ((mode !== 'text' && mode !== 'listing') || !folder) {
  throw new Error('Usage: node check.ts <text|listing> <folder>');
}
const check = new Check();
for (const path of filesIn(folder)) {
  if (mode === 'text' && EXPORT_NAME.test(path)) {
    check.export(path);
  } else if (mode === 'listing' && LISTING_NAME.test(path)) {
    check.listing(path);
  }
}
console.log(JSON.stringify({ ...check.totals, ms: Math.round(check.milliseconds) }));
if (process.env.KINDS) {
  console.log(JSON.stringify(check.kinds));
}
process.exit(check.isPassed ? 0 : 1);
