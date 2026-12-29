// Measures Q-PER-1 as an editor sees it: from the change to the diagnostics, through the packaged server in a process of its own.
import { setTimeout as delay } from 'node:timers/promises';
import { largeObject, largeTable } from '../../core/speed/large.ts';
import { type Change, type Position, SpeedClient, inLine, linesOf, percentile } from './speed-client.ts';

/** Milliseconds. */
const BUDGET = { key: 100, screen: 100, completion: 100, name: 50, occurrences: 250 };
const OBJECT = 'file:///large.cal';
const TABLE = 'file:///table.cal';

const client = new SpeedClient();
const text = largeObject();
const lines = linesOf(text);
const assignments = lines
  .map((row, line) => ({ line, character: row.indexOf(' := ') + 4 }))
  .filter(({ character }) => character > 3);
const everywhere = lines.map((row, line) => ({ line, character: (line * 7) % (row.length + 1) }));

/** Places spread over the whole list, the same in every run. */
const spread = <T>(list: T[], n: number): T => list[Math.floor(list.length * ((n * 0.618) % 0.98))];

/** Prints the times, and gives back the slowest but for one in twenty. */
function report(name: string, times: number[]): number {
  const p95 = percentile(times, 0.95);
  const median = times[times.length >> 1];
  console.log(`${name}: median ${median.toFixed(0)} ms, p95 ${p95.toFixed(0)} ms (${times.length})`);
  return p95;
}

async function openObject() {
  await client.ask('initialize', {
    processId: process.pid,
    rootUri: null,
    capabilities: {},
    initializationOptions: {
      problemsOff: [],
      problemsOn: [],
      hints: { parameterNames: 'all', optionNumbers: true, withRecords: true, temporaryRecords: true },
    },
  });
  client.tell('initialized', {});
  const start = performance.now();
  const problems = await client.open(OBJECT, text);
  const milliseconds = performance.now() - start;
  const { length } = await client.searched(); // every key moves and sends these as well
  console.log(
    `${(text.length / 1e6).toFixed(1)} million characters; opened with ${problems.length} problems after ${milliseconds.toFixed(0)} ms, ${length} with those of meaning`,
  );
}

/** Types at places spread over the whole object, asks for what VS Code asks for after each change, and takes the text out again. */
async function type(typed: string, count: number, places: Position[] = assignments) {
  const textDocument = { uri: OBJECT };
  const shown: number[] = [];
  const outlined: number[] = [];
  for (let i = 0; i < count; i++) {
    const { line, character } = spread(places, i);
    const start = performance.now();
    const diagnostics = client.change(OBJECT, [inLine(line, character, character, typed)]);
    const others = Promise.all([
      client.ask('textDocument/documentSymbol', { textDocument }),
      client.ask('textDocument/foldingRange', { textDocument }),
    ]).then(() => outlined.push(performance.now() - start));
    await diagnostics;
    shown.push(performance.now() - start);
    await others;
    await client.change(OBJECT, [inLine(line, character, character + typed.length, '')]);
  }
  return { shown, outlined };
}

async function isTypingFast(): Promise<boolean> {
  await type('1 + ', 10); // warm up
  const expression = await type('1 + ', 120);
  const comment = await type('{', 40);
  const anywhere = await type('x', 120, everywhere);
  const slowest = Math.max(
    report('one key anywhere, until its problems are shown', anywhere.shown),
    report('one key, until its problems are shown', expression.shown),
    report('opening a comment, until its problems are shown', comment.shown),
  );
  report('one key, until outline and folding are there too', expression.outlined);
  return slowest < BUDGET.key;
}

/** After a pause the server looks for problems in the whole object; the next key comes in the middle of that. */
async function isTypingDuringSearchFast(): Promise<boolean> {
  const pause = 320;
  const times: number[] = [];
  for (let i = 0; i < 40; i++) {
    const { line, character } = spread(assignments, i);
    await client.change(OBJECT, [inLine(line, character, character, ' ')]);
    await delay(pause + i * 10);
    const start = performance.now();
    await client.change(OBJECT, [inLine(line, character, character + 1, '')]);
    times.push(performance.now() - start);
  }
  const start = performance.now();
  await client.searched();
  console.log(`all problems of the object, after the last key: ${(performance.now() - start).toFixed(0)} ms`);
  return report('one key while the whole object is searched for problems', times) < BUDGET.key;
}

interface Question {
  name: string;
  method: string;
  params: (n: number) => object;
  budget: number;
}
const cursor = (n: number) => ({ position: spread(assignments, n) });
const screen = (n: number) => {
  const { line } = spread(assignments, n);
  return { range: { start: { line: Math.max(0, line - 30), character: 0 }, end: { line: line + 30, character: 0 } } };
};
const QUESTIONS: Question[] = [
  { name: 'hover', method: 'textDocument/hover', params: cursor, budget: BUDGET.name },
  { name: 'definition', method: 'textDocument/definition', params: cursor, budget: BUDGET.name },
  {
    name: 'colours of one screen',
    method: 'textDocument/semanticTokens/range',
    params: screen,
    budget: BUDGET.screen,
  },
  { name: 'hints of one screen', method: 'textDocument/inlayHint', params: screen, budget: BUDGET.screen },
  {
    name: 'completion of a bare name',
    method: 'textDocument/completion',
    params: cursor,
    budget: BUDGET.completion,
  },
  { name: 'occurrences', method: 'textDocument/documentHighlight', params: cursor, budget: BUDGET.occurrences },
];

/** A blank comes in with every even key, and goes with the next one. */
async function pressKey(n: number) {
  const { line, character } = spread(assignments, n - (n % 2));
  await client.change(OBJECT, [inLine(line, character, character + (n % 2), n % 2 ? '' : ' ')]);
}

async function isAnswerFast({ name, method, params, budget }: Question, afterKey: boolean): Promise<boolean> {
  const times: number[] = [];
  for (let i = 0; i < 100; i++) {
    if (afterKey) {
      await pressKey(i);
    }
    const start = performance.now();
    await client.ask(method, { textDocument: { uri: OBJECT }, ...params(i) });
    times.push(performance.now() - start);
  }
  return report(`${name}${afterKey ? ', directly after a key' : ''}`, times) <= budget;
}

/** What the editor asks about names: with the cursor going round, and directly after a key, when nothing is known any more (Q-PER-2, B14). */
async function areAnswersFast(): Promise<boolean> {
  let areFast = true;
  for (const afterKey of [false, true]) {
    for (const question of QUESTIONS) {
      areFast = (await isAnswerFast(question, afterKey)) && areFast;
    }
  }
  return areFast;
}

const table = largeTable();
const tableLines = linesOf(table.text);
function tablePosition(offset: number): Position {
  const before = linesOf(table.text.slice(0, offset));
  return { line: before.length - 1, character: before[before.length - 1].length };
}

async function changeTable(changes: Change[]): Promise<number> {
  const start = performance.now();
  const problems = await client.change(TABLE, changes);
  if (problems.length) {
    throw new Error('the change made a problem');
  }
  return performance.now() - start;
}

/** The places outside code. */
async function isTypingInTableFast(): Promise<boolean> {
  let slowest = 0;
  for (const [name, offset] of Object.entries(table.places)) {
    const { line, character } = tablePosition(offset);
    const times: number[] = [];
    for (let i = 0; i < 20; i++) {
      times.push(await changeTable([inLine(line, character, character, 'x')]));
      times.push(await changeTable([inLine(line, character, character + 1, '')]));
    }
    slowest = Math.max(slowest, report(`one key in ${name}, until its problems are shown`, times));
  }
  return slowest < BUDGET.key;
}

/** One key in the name of a field, then a hover in the table's code. */
async function isHoverInTableFast(): Promise<boolean> {
  const warmUp = 10;
  const { line, character } = tablePosition(table.places['the name of a field']);
  const names = tableLines
    .map((row, at) => ({ line: at, character: row.indexOf(' := ') - 1 }))
    .filter((name) => name.character > 0 && name.line > tableLines.length / 2);
  const times: number[] = [];
  for (let i = 0; i < warmUp + 100; i++) {
    await changeTable([inLine(line, character, character + (i % 2), i % 2 ? '' : 'x')]);
    const start = performance.now();
    await client.ask('textDocument/hover', {
      textDocument: { uri: TABLE },
      position: names[(i * 97) % names.length],
    });
    if (i >= warmUp) {
      times.push(performance.now() - start);
    }
  }
  return report('hover in a table, directly after a key', times) <= BUDGET.name;
}

/** In every field at once, from the last to the first, as an editor sends it. */
async function replaceAllInTable() {
  const changes = tableLines
    .flatMap((row, line) => {
      const at = row.indexOf(';Code20 ');
      return at < 0 ? [] : [inLine(line, at + 1, at + 7, 'Code30')];
    })
    .reverse();
  console.log(`Replace All, ${changes.length} changes: ${(await changeTable(changes)).toFixed(0)} ms`);
}

await openObject();
const results = [await isTypingFast(), await isTypingDuringSearchFast(), await areAnswersFast()];
await client.open(TABLE, table.text);
results.push(await isTypingInTableFast(), await isHoverInTableFast());
await replaceAllInTable();
client.stop();
process.exit(results.every(Boolean) ? 0 : 1);
