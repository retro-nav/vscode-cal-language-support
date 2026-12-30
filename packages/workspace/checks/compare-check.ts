// E12: the threads that check a whole project find in real files what one program finds that has everything in its memory. Folders are arguments.
import { resolve } from 'node:path';
import { CalDocument, Lines, Meanings, everyRule, looksLikeCal, problemsToReport, syntaxProblems } from '@cal/core';
import { corpusTexts, count } from '../../core/checks/corpus.ts';
import { Index, checkFiles } from '../src/index.ts';

const READING_MS = 60_000;
const folders = process.argv.slice(2).map((folder) => resolve(folder));

const index = new Index(resolve('packages/workspace/src/reading/worker.ts'));
await index.start(folders);
if (!(await index.ready(READING_MS))) {
  throw new Error('the files were not read in time');
}
const { files, failed } = await checkFiles(
  index,
  resolve('packages/workspace/src/checking/checker.ts'),
  { settings: { rules: everyRule } },
  { stopped: () => false, progress: () => {} },
);

const inThreads = new Set<string>();
const counts = new Map<string, number>();
for (const { file, findings } of files) {
  for (const { code, line, character, details, severity = '' } of findings) {
    inThreads.add(`${file}:${line + 1}:${character + 1} ${code} ${severity} ${details.join(' | ')}`);
    count(counts, code);
  }
}
const alone = new Set<string>();
let texts = 0;
for (const { file, text } of corpusTexts(folders)) {
  if (!looksLikeCal(text)) {
    continue;
  }
  texts++;
  const doc = new CalDocument(text);
  const lines = new Lines(text);
  const ofMeaning = [...problemsToReport(doc, new Meanings(doc, index), { rules: everyRule })].flat();
  for (const problem of [...syntaxProblems(doc), ...ofMeaning]) {
    const { line, character } = lines.position(problem.start);
    const severity = ('severity' in problem && problem.severity) || '';
    alone.add(
      `${file}:${line + 1}:${character + 1} ${problem.code} ${severity} ${(problem.details ?? []).join(' | ')}`,
    );
  }
}
index.stop();
const differences = [
  ...[...alone].filter((found) => !inThreads.has(found)).map((found) => `not in threads: ${found}`),
  ...[...inThreads].filter((found) => !alone.has(found)).map((found) => `only in threads: ${found}`),
];
for (const difference of differences.slice(0, 20)) {
  console.log(difference);
}
console.log(
  JSON.stringify({
    files: texts,
    failed: failed.size,
    differences: differences.length,
    ...Object.fromEntries([...counts].sort()),
  }),
);
process.exit(texts && inThreads.size && !failed.size && !differences.length ? 0 : 1);
