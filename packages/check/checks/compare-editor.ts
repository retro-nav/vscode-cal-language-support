// E12: in real files the editor shows what the command line reports, with every rule on (specs/006: G16). Folders are arguments.
import { cpSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DiagnosticSeverity, type PublishDiagnosticsParams } from 'vscode-languageserver/node';
import { corpusTexts } from '../../core/checks/corpus.ts';
import {
  connectEditor,
  initialize,
  makeTemporaryFolder,
  openDocument,
  removeFolder,
  waitUntilRead,
} from '../../server/test/editor.ts';
import { CHECKER, WORKER } from '../../workspace/test/programs.ts';
import { run } from '../src/run.ts';

/** The editor is ready when nothing has come for so long. */
const QUIET_MS = 8000;
/** What the editor fades or strikes through is a hint in a report. */
const SEVERITY: Record<DiagnosticSeverity, string> = {
  [DiagnosticSeverity.Error]: 'error',
  [DiagnosticSeverity.Warning]: 'warning',
  [DiagnosticSeverity.Information]: 'hint',
  [DiagnosticSeverity.Hint]: 'hint',
};

interface Outcome {
  outcome: string;
  reason?: string;
}

async function onCommandLine(folder: string): Promise<Set<string>> {
  const lines: string[] = [];
  const say = (text: string) => void process.stderr.write(text);
  const code = await run(['--fail-on', 'never'], {
    programs: { worker: WORKER, checker: CHECKER },
    currentFolder: folder,
    output: (text) => void lines.push(...text.split('\n').filter(Boolean)),
    say,
  });
  if (code !== 0) {
    throw new Error(`cal-check ended with ${code}`);
  }
  return new Set(lines);
}

async function inEditor(folder: string): Promise<Set<string>> {
  const editor = connectEditor();
  const published = new Map<string, PublishDiagnosticsParams>();
  let last = performance.now();
  editor.onNotification('textDocument/publishDiagnostics', (params: PublishDiagnosticsParams) => {
    published.set(params.uri, params);
    last = performance.now();
  });
  const unusedNews = new Promise<Outcome>((tell) => editor.onNotification('cal/project/unusedSearched', tell));
  editor.listen();
  await initialize(editor, [folder]);
  await editor.sendNotification('initialized', {});
  await waitUntilRead(editor);
  for (const { file, text } of corpusTexts([folder])) {
    await openDocument(editor, pathToFileURL(file).href, text);
  }
  // What nothing in the project uses comes from the check of the whole project, and the list joins the search for it.
  requireOutcome('checked', await editor.sendRequest('cal/project/check'));
  requireOutcome('found', await editor.sendRequest('cal/unused/find'));
  requireOutcome('found', await unusedNews);
  while (performance.now() - last < QUIET_MS) {
    await new Promise((next) => setTimeout(next, 200));
  }
  editor.dispose();
  return new Set([...published.values()].flatMap((params) => linesOf(folder, params)));
}

/** Without it the difference would look like findings that are lost. */
function requireOutcome(wanted: string, answer: Outcome) {
  if (answer.outcome !== wanted) {
    throw new Error(`the server answered '${answer.outcome}': ${answer.reason}`);
  }
}

/** As the command line writes them. */
function linesOf(folder: string, { uri, diagnostics }: PublishDiagnosticsParams): string[] {
  const file = fileURLToPath(uri).slice(folder.length + 1);
  return diagnostics.map(({ range, severity = DiagnosticSeverity.Error, code, message }) => {
    const { line, character } = range.start;
    const words = (typeof message === 'string' ? message : message.value).replace(/[\r\n]+/g, ' ');
    return `${file}:${line + 1}:${character + 1}: ${SEVERITY[severity]} ${code}: ${words}`;
  });
}

const project = makeTemporaryFolder();
for (const folder of process.argv.slice(2).map((name) => resolve(name))) {
  cpSync(folder, join(project, basename(folder)), { recursive: true });
}
writeFileSync(join(project, 'cal-rules.json'), '{ "languages": ["ENU", "DEU"] }');
const reported = await onCommandLine(project);
const shown = await inEditor(project);
removeFolder(project);

const differences = [
  ...[...reported].filter((line) => !shown.has(line)).map((line) => `not in the editor: ${line}`),
  ...[...shown].filter((line) => !reported.has(line)).map((line) => `only in the editor: ${line}`),
];
for (const difference of differences.slice(0, 20)) {
  console.log(difference);
}
console.log(JSON.stringify({ onCommandLine: reported.size, inEditor: shown.size, differences: differences.length }));
process.exit(reported.size && !differences.length ? 0 : 1);
