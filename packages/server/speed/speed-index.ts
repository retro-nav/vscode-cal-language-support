// Measures Q-PER-3 and Q-PER-4 (B13, C14, C16, E14, F-LNS-1): the packaged server reads 300 MB while somebody types in an object of 3.5 MB, looks for uses and counts them for lenses, starts again from its cache, and checks the whole project. Run `package` first.
import type { ChildProcess } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { largeObject } from '../../core/speed/large.ts';
import { SpeedClient, inLine, linesOf, percentile } from './speed-client.ts';
import { joinFiles, makeExport } from '../../workspace/speed/export.ts';

const FOLDER = '/tmp/export';
const FOLDER_WITH_ONE_FILE = '/tmp/whole';
const FOLDER_WITH_LENSES = '/tmp/part';
const OBJECT = 'file:///large.cal';
const BUDGET = { firstSeconds: 15, restartSeconds: 3, megabytes: 1500, keyMilliseconds: 100, stopMilliseconds: 1000 };
/** A name that every file has, and one that few have. */
const SEARCHED = ['ERROR', 'GETLASTERRORTEXT'];
/** The most that the server shows in one document. */
const SHOWN_PROBLEMS = 1000;
/** So many of the files are just under the size up to which lenses are counted. */
const FILES_WITH_LENSES = 1550;
/** So many lenses are on one screen at most. */
const LENSES_ON_SCREEN = 40;

interface IndexState {
  state: string;
  files: number;
  objects: number;
  failed: number;
}

const text = largeObject();
const rows = linesOf(text);
const typedLine = rows.findIndex((row, i) => i > 30_000 && row.includes(' := '));
const typedCharacter = rows[typedLine].indexOf(' := ') + 4;

const pause = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));
const p95 = (times: number[]) => percentile(times, 0.95);

/** The most memory that the server has had, in megabytes. */
function peakMemory({ pid }: ChildProcess): number {
  const kilobytes = /VmHWM:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1];
  if (!kilobytes) {
    throw new Error('the system does not say how much memory the server has had');
  }
  return Number(kilobytes) / 1024;
}
/** Seconds of processor time that the server has used, in all its threads: other programs on the computer change them little. */
function processorSeconds({ pid }: ChildProcess): number {
  const fields = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ');
  const [user, system] = [Number(fields[11]), Number(fields[12])]; // utime and stime of proc(5), in hundredths
  return (user + system) / 100;
}

/** Somebody who types and takes the letter out again, while the server is busy with a folder. */
class Session {
  readonly client = new SpeedClient();
  private isTyped = false;

  async open(folder: string, cache: string) {
    await this.client.ask('initialize', {
      processId: process.pid,
      rootUri: null,
      capabilities: {},
      initializationOptions: { cache },
      workspaceFolders: [{ uri: `file://${folder}`, name: 'export' }],
    });
    await this.client.open(OBJECT, text);
    for (let i = 0; i < 20; i++) {
      await this.pressKey(); // warm up
    }
  }
  /** Milliseconds until the problems of the change are shown. */
  async pressKey(): Promise<number> {
    const start = performance.now();
    const end = typedCharacter + (this.isTyped ? 1 : 0);
    const change = inLine(typedLine, typedCharacter, end, this.isTyped ? '' : '-');
    this.isTyped = !this.isTyped;
    await this.client.change(OBJECT, [change]);
    return performance.now() - start;
  }
}

/** Reads the folder while somebody types. */
async function measureReading(session: Session, what: string, isRestart: boolean): Promise<boolean> {
  const { client } = session;
  const start = performance.now();
  const secondsBefore = processorSeconds(client.server);
  const keys: number[] = [];
  client.tell('initialized', {});
  let index: IndexState;
  do {
    keys.push(await session.pressKey());
    ({ index } = await client.ask<{ index: IndexState }>('cal/state', {}));
    await pause(isRestart ? 200 : 30); // a restart is measured with somebody who types fast, reading everything with one who never rests
  } while (index.state !== 'ready');
  const seconds = (performance.now() - start) / 1000;
  const megabytes = peakMemory(client.server);
  const longestKey = Math.max(...keys);
  const usualKey = p95(keys);
  const processor = processorSeconds(client.server) - secondsBefore;
  console.log(
    `${what}: ${index.objects} objects in ${seconds.toFixed(1)} s (${processor.toFixed(1)} s of processor time), at most ${megabytes.toFixed(0)} MB; a key meanwhile p95 ${usualKey.toFixed(0)} ms, longest ${longestKey.toFixed(0)} ms (${keys.length}); ${index.failed} files failed`,
  );
  const isFast = isRestart
    ? seconds < BUDGET.restartSeconds
    : seconds < BUDGET.firstSeconds && megabytes < BUDGET.megabytes;
  return isFast && usualKey < BUDGET.keyMilliseconds && !index.failed;
}

/** The object names much that is not there. From now on every key sends as many problems as are ever shown. */
async function untilProblemsShown(session: Session) {
  await session.pressKey();
  const { length } = await session.client.searched();
  if (length < SHOWN_PROBLEMS) {
    throw new Error(`only ${length} problems are shown, so keys are measured without the work of sending them`);
  }
}

/** Looks for the uses of a word while somebody types (C16). */
async function measureUses(session: Session, word: string): Promise<boolean> {
  const { client } = session;
  const pattern = new RegExp(`\\b${word}\\b`);
  const line = rows.findIndex((row) => pattern.test(row));
  const keys: number[] = [];
  const start = performance.now();
  let uses: unknown[] | undefined;
  void client
    .ask<unknown[]>('textDocument/references', {
      textDocument: { uri: OBJECT },
      position: { line, character: rows[line].search(pattern) + 1 },
      context: { includeDeclaration: false },
    })
    .then((answer) => {
      uses = answer;
    });
  do {
    if (performance.now() - start > 300) {
      keys.push(await session.pressKey());
    }
    await pause(30);
  } while (!uses);
  const seconds = (performance.now() - start) / 1000;
  const usualKey = p95(keys);
  console.log(
    `  uses of ${word}: ${uses.length} in ${seconds.toFixed(1)} s; a key meanwhile p95 ${usualKey.toFixed(0)} ms (${keys.length}); at most ${peakMemory(client.server).toFixed(0)} MB in all`,
  );
  return usualKey < BUDGET.keyMilliseconds && uses.length > 0;
}

interface CheckAnswer {
  outcome: string;
  summary?: { files: number; isNew: { error: number; warning: number; hint: number }; failed: number };
}

/** Checks the whole project with every rule while somebody types, and stops a second check (E14). */
async function measureCheck(folder: string): Promise<boolean> {
  const rules = join(folder, 'cal-rules.yaml');
  writeFileSync(rules, '{}');
  const session = new Session();
  await session.open(folder, `${folder}.bin`);
  await measureReading(session, '  before the check', true);
  const { client } = session;
  const check = () => client.ask<CheckAnswer>('cal/project/check', {});
  const keys: number[] = [];
  const start = performance.now();
  const secondsBefore = processorSeconds(client.server);
  let answer: CheckAnswer | undefined;
  void check().then((given) => {
    answer = given;
  });
  do {
    keys.push(await session.pressKey());
    await pause(30);
  } while (!answer);
  const seconds = (performance.now() - start) / 1000;
  const processor = processorSeconds(client.server) - secondsBefore;
  for (let i = 0; i < 20; i++) {
    keys.push(await session.pressKey()); // what was found is still being sent
  }
  const isListFast = await measureUnused(session);
  const stopped = check();
  await pause(3000);
  const stopStart = performance.now();
  void check().catch(() => {}); // it ends with the server
  const { outcome } = await stopped;
  const stopTime = performance.now() - stopStart;
  const usualKey = p95(keys);
  console.log(
    `  checked in ${seconds.toFixed(1)} s (${processor.toFixed(1)} s of processor time): ${JSON.stringify(answer)}; a key meanwhile p95 ${usualKey.toFixed(0)} ms, longest ${Math.max(...keys).toFixed(0)} ms (${keys.length}); ${outcome} after ${stopTime.toFixed(0)} ms; at most ${peakMemory(client.server).toFixed(0)} MB in all`,
  );
  client.stop();
  rmSync(rules);
  const isWhole = answer.outcome === 'checked' && !answer.summary?.failed && outcome === 'stopped';
  return isWhole && isListFast && usualKey < BUDGET.keyMilliseconds && stopTime < BUDGET.stopMilliseconds;
}

/** After a check the search for unused code runs in the background, and the list waits for the same search (specs/006: G15). */
async function measureUnused(session: Session): Promise<boolean> {
  const { client } = session;
  const keys: number[] = [];
  const start = performance.now();
  let list: { things?: unknown[] } | undefined;
  void client.ask<{ things?: unknown[] }>('cal/unused/find', {}).then((answer) => {
    list = answer;
  });
  do {
    keys.push(await session.pressKey());
    await pause(30);
  } while (!list);
  const seconds = (performance.now() - start) / 1000;
  for (let i = 0; i < 20; i++) {
    keys.push(await session.pressKey());
  }
  const usualKey = p95(keys);
  console.log(
    `  ${list.things?.length} unused things listed ${seconds.toFixed(1)} s later; a key meanwhile p95 ${usualKey.toFixed(0)} ms, longest ${Math.max(...keys).toFixed(0)} ms (${keys.length}); at most ${peakMemory(client.server).toFixed(0)} MB in all`,
  );
  return usualKey < BUDGET.keyMilliseconds && (list.things?.length ?? 0) > 0;
}

interface Lens {
  command?: { title: string };
}

/** Counts for one screen of lenses in a table, while somebody types in another object (F-LNS-1). */
async function measureLenses(folder: string): Promise<boolean> {
  const session = new Session();
  await session.open(folder, `${folder}.bin`);
  await measureReading(session, `${FILES_WITH_LENSES} files`, false);
  await untilProblemsShown(session);
  const { client } = session;
  const uri = `file://${join(folder, tableIn(folder))}`;
  await client.open(uri, readFileSync(new URL(uri), 'latin1'));
  const lenses = await client.ask<Lens[]>('textDocument/codeLens', { textDocument: { uri } });
  const uncounted = lenses.filter(({ command }) => !command).slice(0, LENSES_ON_SCREEN);
  const keys: number[] = [];
  const start = performance.now();
  const secondsBefore = processorSeconds(client.server);
  let counted: Lens[] | undefined;
  void Promise.all(uncounted.map((lens) => client.ask<Lens>('codeLens/resolve', lens))).then((answers) => {
    counted = answers;
  });
  do {
    keys.push(await session.pressKey());
    await pause(30);
  } while (!counted);
  const seconds = (performance.now() - start) / 1000;
  const processor = processorSeconds(client.server) - secondsBefore;
  const usualKey = p95(keys);
  const isCounted = counted.length > 0 && counted.every(({ command }) => /\d|not named/.test(command?.title ?? ''));
  console.log(
    `  ${counted.length} lenses in ${seconds.toFixed(1)} s (${processor.toFixed(1)} s of processor time), ${isCounted ? '' : 'not '}all counted; a key meanwhile p95 ${usualKey.toFixed(0)} ms (${keys.length}); at most ${peakMemory(client.server).toFixed(0)} MB in all`,
  );
  client.stop();
  return usualKey < BUDGET.keyMilliseconds && isCounted;
}

/** The table with the most fields. */
function tableIn(folder: string): string {
  const fieldsOf = (name: string) => {
    const source = readFileSync(join(folder, name), 'latin1');
    return source.startsWith('OBJECT Table ') ? source.split(/^ {4}\{ \d+ /m).length : 0;
  };
  const [first] = readdirSync(folder)
    .slice(0, 500)
    .map((name) => ({ name, fields: fieldsOf(name) }))
    .sort((a, b) => b.fields - a.fields);
  return first.name;
}

async function cacheWritten(cache: string) {
  const start = performance.now();
  while (!existsSync(cache) && performance.now() - start < 30_000) {
    await pause(50);
  }
}

async function measure(what: string, folder: string): Promise<boolean> {
  const cache = `${folder}.bin`;
  const first = new Session();
  await first.open(folder, cache);
  const results = [await measureReading(first, what, false)];
  await untilProblemsShown(first);
  await cacheWritten(cache);
  for (const word of SEARCHED) {
    results.push(await measureUses(first, word));
  }
  first.client.stop();
  const second = new Session();
  await second.open(folder, cache);
  results.push(await measureReading(second, `${what}, again`, true));
  second.client.stop();
  results.push(await measureCheck(folder));
  return results.every(Boolean);
}

function copyFiles(folder: string, into: string, count: number) {
  mkdirSync(into, { recursive: true });
  for (const name of readdirSync(folder).slice(0, count)) {
    copyFileSync(join(folder, name), join(into, name));
  }
}

console.log(`${(makeExport(FOLDER) / 1e6).toFixed(0)} MB`);
copyFiles(FOLDER, FOLDER_WITH_LENSES, FILES_WITH_LENSES);
const areLensesFast = await measureLenses(FOLDER_WITH_LENSES);
const areFilesFast = await measure('10,000 files', FOLDER);
joinFiles(FOLDER, FOLDER_WITH_ONE_FILE);
rmSync(FOLDER, { recursive: true });
const isOneFileFast = await measure('one file', FOLDER_WITH_ONE_FILE);
process.exit(areLensesFast && areFilesFast && isOneFileFast ? 0 : 1);
