// Measures Q-PER-1 on one object of 3.5 MB, joined from the functions of cal-open-library: opening it, and typing in it.
import { largeObject, largeTable } from './large.ts';
import { CalDocument, type Edit, Lines, folds, outline } from '../src/index.ts';

const BUDGET_MS = 100;
/** Nobody waits for the folds of a damaged file as for a key. */
const DAMAGED_BUDGET_MS = 500;

function timed(action: () => void): number {
  const started = performance.now();
  action();
  return performance.now() - started;
}
/** Prints the times and returns the 95th percentile. */
function report(what: string, times: number[]): number {
  times.sort((a, b) => a - b);
  const median = times[times.length >> 1];
  const p95 = times[Math.floor(times.length * 0.95)];
  console.log(`${what}: median ${median.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms`);
  return p95;
}
const repeat = <Result>(count: number, action: (index: number) => Result) =>
  Array.from({ length: count }, (_, i) => action(i));
const measure = (what: string, count: number, action: () => void) =>
  report(
    what,
    repeat(count, () => timed(action)),
  );

/** The same places every time. */
class SeededRandom {
  private seed = 1;
  /** Below 1. `Math.imul` keeps the numbers whole, so that they do not soon repeat. */
  next(): number {
    this.seed = (Math.imul(this.seed, 1103515245) + 12345) & 0x7fffffff;
    return this.seed / 0x7fffffff;
  }
}
const random = new SeededRandom();

/** An editor's work for each key: the tree, the lines and the problems. Counts how the changes were read. */
class Typist {
  readonly doc: CalDocument;
  readonly reads = { part: 0, full: 0 };

  constructor(doc: CalDocument) {
    this.doc = doc;
  }
  type(edits: () => Edit[], withLines = true): number {
    const time = timed(() => {
      for (const edit of edits()) {
        this.doc.edit(edit);
      }
      if (withLines) {
        new Lines(this.doc.text);
      }
      this.doc.problems();
    });
    this.reads[this.doc.lastParse]++;
    return time;
  }
  /** The end of `wanted`, searched for from a random place on, and behind the next `before` if that is given. */
  randomPlace(wanted: string, before = ''): number {
    const { text } = this.doc;
    const from = text.indexOf(before, Math.floor(random.next() * text.length * 0.99));
    const at = text.indexOf(wanted, Math.max(0, from));
    if (at < 0) {
      throw new Error('no place to type');
    }
    return at + wanted.length;
  }
}

const insert = (at: number, text: string): Edit => ({ start: at, end: at, text });
const remove = (at: number, length: number): Edit => ({ start: at, end: at + length, text: '' });

function measureKeys(typist: Typist): number[] {
  const { doc } = typist;
  const p95s = [
    report(
      'one key in a function: tree, lines, problems',
      repeat(200, () => typist.type(() => [insert(typist.randomPlace(' := '), '1 + ')])),
    ),
    report(
      'one key in the parameters of a function',
      repeat(100, () => typist.type(() => [insert(typist.randomPlace('(', '    PROCEDURE '), 'Q@1:Integer;')])),
    ),
    report(
      'one key in the global variables',
      repeat(100, () => {
        const at = doc.text.indexOf('Global150@');
        if (at < 0) {
          throw new Error('no globals');
        }
        const inName = at + 'Global'.length;
        return typist.type(() => [insert(inName, 'x'), remove(inName, 1)]);
      }),
    ),
  ];
  const { part, full } = typist.reads;
  console.log(`read in part: ${part} of ${part + full}`);
  return p95s;
}

/** Anywhere at all: in names, between functions, in an END. Each sign is typed and taken out again. */
function measureAnyPlace(doc: CalDocument): number {
  const typist = new Typist(doc);
  const times: number[] = [];
  for (const sign of ['x', ';', '{', "'", '"', '(', '\r\n', 'END']) {
    for (let i = 0; i < 40; i++) {
      const at = Math.floor(random.next() * doc.text.length);
      times.push(
        typist.type(() => [insert(at, sign)], false),
        typist.type(() => [remove(at, sign.length)], false),
      );
    }
  }
  const p95 = report('one sign at any place', times);
  console.log(`read in full: ${typist.reads.full} of ${times.length}`);
  return p95;
}

function measureTable(): number[] {
  const { text, places } = largeTable();
  const doc = new CalDocument(text);
  return Object.entries(places).map(([name, at]) => {
    const typist = new Typist(doc);
    const p95 = report(
      `table: one key in ${name}`,
      repeat(40, (i) => typist.type(() => [i % 2 ? remove(at, 1) : insert(at, 'x')], false)),
    );
    if (!typist.reads.full) {
      return p95;
    }
    console.log(`read in full: ${typist.reads.full} of 40`);
    return Number.POSITIVE_INFINITY;
  });
}

/** Somebody types a comment: '{', then its text, while its '}' is still missing. */
function measureOpenComment(doc: CalDocument): number[] {
  const typist = new Typist(doc);
  const atEnds: number[] = [];
  const inside: number[] = [];
  const words = 'why';
  for (let i = 0; i < 25; i++) {
    const at = doc.text.indexOf(' := ', Math.floor(random.next() * doc.text.length * 0.98));
    atEnds.push(typist.type(() => [insert(at, '{')]));
    for (const [index, letter] of [...words].entries()) {
      inside.push(typist.type(() => [insert(at + 1 + index, letter)]));
    }
    atEnds.push(typist.type(() => [remove(at, 1 + words.length)]));
  }
  const p95s = [report('opening a comment, and removing it', atEnds), report('one key inside an open comment', inside)];
  console.log(`read in part: ${typist.reads.part} of ${atEnds.length + inside.length}`);
  return p95s;
}

function measureDamagedHeader(text: string): number {
  const doc = new CalDocument(text.replace('Codeunit 50000', 'Codeunit x50000'));
  const lines = new Lines(doc.text);
  return measure('folding while the header is damaged', 5, () => folds(doc, lines));
}

const text = largeObject();
console.log(`${(text.length / 1e6).toFixed(1)} million characters`);
console.log(`first parse, cold: ${timed(() => new CalDocument(text)).toFixed(0)} ms`);
measure('parse everything', 10, () => new CalDocument(text));

const doc = new CalDocument(text);
const keys = [...measureKeys(new Typist(doc)), measureAnyPlace(doc), ...measureTable()];
const lines = new Lines(doc.text);
measure('outline', 10, () => outline(doc));
measure('folding', 10, () => folds(doc, lines));
const damaged = measureDamagedHeader(text);
keys.push(...measureOpenComment(doc));

process.exit(Math.max(...keys) < BUDGET_MS && damaged < DAMAGED_BUDGET_MS ? 0 : 1);
