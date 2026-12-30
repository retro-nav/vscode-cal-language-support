// Measures E14: all files of an export of 300 MB are checked, in 10,000 files and in one. Run `package` first: the threads run the packaged programs.
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { everyRule } from '@cal/core';
import { Index, checkFiles } from '../src/index.ts';
import { joinFiles, makeExport } from './export.ts';

const FOLDER = '/tmp/export';
const FOLDER_WITH_ONE_FILE = '/tmp/whole';
const BUDGET = { seconds: 60, megabytes: 2000 };
const READING_MS = 120_000;
const WORKER = resolve('packages/client/dist/worker.js');
const CHECKER = resolve('packages/client/dist/checker.js');

/** The most memory that this program has had, with all its threads. It never falls, so each measurement runs in a program of its own. */
function peakMegabytes(): number {
  const kilobytes = /VmHWM:\s+(\d+)/.exec(readFileSync('/proc/self/status', 'utf8'))?.[1];
  if (!kilobytes) {
    throw new Error('the system does not say how much memory this program has had');
  }
  return Number(kilobytes) / 1024;
}

async function measure(folder: string, uses: boolean): Promise<boolean> {
  const start = performance.now();
  const secondsSince = () => (performance.now() - start) / 1000;
  const index = new Index(WORKER);
  await index.start([folder]);
  if (!(await index.ready(READING_MS))) {
    throw new Error('the files were not read in time');
  }
  const read = secondsSince();
  const readMegabytes = peakMegabytes();
  const { files, failed, unused } = await checkFiles(
    index,
    CHECKER,
    { settings: { rules: everyRule }, uses },
    { stopped: () => false, progress: () => {} },
  );
  const seconds = secondsSince();
  const megabytes = peakMegabytes();
  const count = files.reduce((sum, { findings }) => sum + findings.length, 0);
  const { user, system } = process.cpuUsage();
  console.log(
    `${folder}: read in ${read.toFixed(1)} s (${readMegabytes.toFixed(0)} MB), checked after ${seconds.toFixed(1)} s; ${((user + system) / 1e6).toFixed(0)} s of processor time, at most ${megabytes.toFixed(0)} MB; ${count} findings in ${files.length} files, ${failed.size} failed${unused ? `; ${unused.length} unused` : ''}`,
  );
  for (const [file, reason] of [...failed].slice(0, 5)) {
    console.log(`  ${file}: ${reason}`);
  }
  index.stop();
  return seconds < BUDGET.seconds && megabytes < BUDGET.megabytes && !failed.size && count > 0;
}

const [folder, uses] = process.argv.slice(2);
if (folder) {
  process.exit((await measure(folder, uses === 'uses')) ? 0 : 1);
}

/** Without and with what nothing uses, one after the other (specs/006: G15). */
const measureAlone = (path: string) =>
  ['', 'uses']
    .map((uses) => spawnSync(process.execPath, [import.meta.filename, path, uses], { stdio: 'inherit' }).status === 0)
    .every(Boolean);
console.log(`${(makeExport(FOLDER) / 1e6).toFixed(0)} MB`);
const areFilesFast = measureAlone(FOLDER);
joinFiles(FOLDER, FOLDER_WITH_ONE_FILE);
rmSync(FOLDER, { recursive: true });
const isOneFileFast = measureAlone(FOLDER_WITH_ONE_FILE);
process.exit(areFilesFast && isOneFileFast ? 0 : 1);
