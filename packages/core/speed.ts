// Measures Q-PER-1 on one object of 3.5 MB, joined from the functions of cal-open-library: opening it, and typing in it.
import { largeObject, largeTable } from './large.ts';
import { CalDocument, Lines, folds, outline } from './src/index.ts';

const BUDGET = 100;
const text = largeObject();
const ms = (f: () => void) => {
  const t = performance.now();
  f();
  return performance.now() - t;
};
const report = (name: string, times: number[]) => {
  times.sort((a, b) => a - b);
  console.log(
    `${name}: median ${times[times.length >> 1].toFixed(1)} ms, p95 ${times[Math.floor(times.length * 0.95)].toFixed(1)} ms`,
  );
  return times[Math.floor(times.length * 0.95)];
};

console.log(`${(text.length / 1e6).toFixed(1)} million characters`);
console.log(`first parse, cold: ${ms(() => new CalDocument(text)).toFixed(0)} ms`);
report(
  'parse everything',
  Array.from({ length: 10 }, () => ms(() => new CalDocument(text))),
);
const doc = new CalDocument(text);
let seed = 1;
let parts = 0;
/** The same places every time. Math.imul keeps the numbers whole, so that they do not soon repeat. */
const random = () => {
  seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
};
const keystroke = (what: string, behind = ' := ', after = '') =>
  ms(() => {
    let at = Math.floor(random() * doc.text.length * 0.99);
    at = doc.text.indexOf(behind, Math.max(0, doc.text.indexOf(after, at))) + behind.length;
    if (at < behind.length) {
      throw new Error('no place to type');
    }
    doc.edit({ start: at, end: at, text: what });
    if (doc.lastParse === 'part') {
      parts++;
    }
    new Lines(doc.text);
    doc.problems();
  });
const plain = report(
  'one key in a function: tree, lines, problems',
  Array.from({ length: 200 }, () => keystroke('1 + ')),
);
const signature = report(
  'one key in the parameters of a function',
  Array.from({ length: 100 }, () => keystroke('Q@1:Integer;', '(', '    PROCEDURE ')),
);
const declaration = report(
  'one key in the global variables',
  Array.from({ length: 100 }, () => {
    const at = doc.text.indexOf('Global150@') + 6;
    if (at < 6) {
      throw new Error('no globals');
    }
    return ms(() => {
      doc.edit({ start: at, end: at, text: 'x' });
      doc.edit({ start: at, end: at + 1, text: '' });
      if (doc.lastParse === 'part') {
        parts++;
      }
      new Lines(doc.text);
      doc.problems();
    });
  }),
);
console.log(`read in part: ${parts} of 400`);
// Anywhere at all: in names, between functions, in an END. Each sign is typed and taken out again.
const anywhere: number[] = [];
let full = 0;
for (const what of ['x', ';', '{', "'", '"', '(', '\r\n', 'END']) {
  for (let i = 0; i < 40; i++) {
    const at = Math.floor(random() * doc.text.length);
    for (const e of [
      { start: at, end: at, text: what },
      { start: at, end: at + what.length, text: '' },
    ]) {
      anywhere.push(
        ms(() => {
          doc.edit(e);
          doc.problems();
        }),
      );
      if (doc.lastParse === 'full') {
        full++;
      }
    }
  }
}
const anyplace = report('one sign at any place', anywhere);
console.log(`read in full: ${full} of ${anywhere.length}`);
const table = largeTable();
const tableDoc = new CalDocument(table.text);
let outside = 0;
for (const [name, at] of Object.entries(table.places)) {
  let whole = 0;
  outside = Math.max(
    outside,
    report(
      `table: one key in ${name}`,
      Array.from({ length: 40 }, (_, i) =>
        ms(() => {
          tableDoc.edit(i % 2 ? { start: at, end: at + 1, text: '' } : { start: at, end: at, text: 'x' });
          tableDoc.problems();
          if (tableDoc.lastParse === 'full') {
            whole++;
          }
        }),
      ),
    ),
  );
  if (whole) {
    console.log(`read in full: ${whole} of 40`);
    outside = BUDGET;
  }
}
const lines = new Lines(doc.text);
report(
  'outline',
  Array.from({ length: 10 }, () => ms(() => outline(doc))),
);
report(
  'folding',
  Array.from({ length: 10 }, () => ms(() => folds(doc, lines))),
);
const header = new CalDocument(text.replace('Codeunit 50000', 'Codeunit x50000'));
const headerLines = new Lines(header.text);
const damaged = report(
  'folding while the header is damaged',
  Array.from({ length: 5 }, () => ms(() => folds(header, headerLines))),
);
// Somebody types a comment: '{', then its text, while its '}' is still missing.
const before = parts;
const open: number[] = [];
const inside: number[] = [];
for (let i = 0; i < 25; i++) {
  const at = doc.text.indexOf(' := ', Math.floor(random() * doc.text.length * 0.98));
  const key = (start: number, end: number, what: string) =>
    ms(() => {
      doc.edit({ start, end, text: what });
      if (doc.lastParse === 'part') {
        parts++;
      }
      new Lines(doc.text);
      doc.problems();
    });
  open.push(key(at, at, '{'));
  for (const [n, c] of [...'why'].entries()) {
    inside.push(key(at + 1 + n, at + 1 + n, c));
  }
  open.push(key(at, at + 4, ''));
}
const opening = report('opening a comment, and removing it', open);
const worst = report('one key inside an open comment', inside);
console.log(`read in part: ${parts - before} of ${open.length + inside.length}`);
process.exit(
  Math.max(plain, anyplace, outside, signature, declaration, opening, worst) < BUDGET && damaged < BUDGET * 5 ? 0 : 1,
);
