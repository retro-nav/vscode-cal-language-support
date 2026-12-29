// Installs the packaged extension in a VS Code of its own, as a user would, and runs suite.cjs inside it: on Linux, Windows and Mac.
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { downloadAndUnzipVSCode, resolveCliPathFromVSCodeExecutablePath, runTests } from '@vscode/test-electron';

const PACKAGE = resolve('dist/cal-language.vsix');
const FILES = {
  'cp850.cal': 'FMT/FMT-003-code-page-850',
  'Größe, 100%/cp1252.TXT': 'FMT/FMT-003-code-page-1252',
  'page.txt': 'FMT/FMT-034-actions-then-property',
  'else.cal': 'STM/STM-002-semicolon-before-else',
  'names.cal': 'RES/RES-024-same-word-is-no-use',
};

/** The version that the container has, so that every system is tested with the same one. */
function pinnedVersion(): string {
  const version = /VSCODE_VERSION: ([\d.]+)/.exec(readFileSync('compose.yaml', 'utf8'))?.[1];
  if (!version) {
    throw new Error('compose.yaml names no VSCODE_VERSION');
  }
  return version;
}

function makeFolders() {
  // Windows gives the short name of the folder (RUNNER~1), but tells about changes in it under the long one.
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'cal-')));
  const folders = {
    files: join(root, 'files'),
    tests: join(root, 'tests'),
    user: join(root, 'user'),
    extensions: join(root, 'ext'),
  };
  mkdirSync(join(folders.files, 'Größe, 100%'), { recursive: true });
  mkdirSync(folders.tests);
  copyFileSync('tools/vscode-test/suite.cjs', join(folders.tests, 'suite.cjs'));
  const manifest = { name: 'cal-tests', publisher: 'test', version: '0.0.1', engines: { vscode: '^1.100.0' } };
  writeFileSync(join(folders.tests, 'package.json'), JSON.stringify(manifest));
  for (const [name, conformanceCase] of Object.entries(FILES)) {
    copyFileSync(join('conformance', conformanceCase, 'input.txt'), join(folders.files, name));
  }
  writeFileSync(join(folders.files, 'letter.txt'), 'Dear OBJECT Table 18, this is a letter\n');
  return { ...folders, report: join(root, 'report.txt'), log: join(root, 'log.txt') };
}

function install(vscode: string, profile: string[]) {
  const command = [resolveCliPathFromVSCodeExecutablePath(vscode), ...profile, `--install-extension=${PACKAGE}`];
  const [program, ...options] = command;
  const { status, error } =
    process.platform === 'win32' // starts `code.cmd` only through its shell
      ? spawnSync(command.map((part) => `"${part}"`).join(' '), { shell: true, stdio: 'inherit' })
      : spawnSync(program, options, { stdio: 'inherit' });
  if (error || status !== 0) {
    throw new Error(`the package cannot be installed: ${error ?? `exit ${status}`}`);
  }
}

const version = pinnedVersion();
const vscode = process.env.VSCODE_PATH ?? (await downloadAndUnzipVSCode(version));
console.log(`VS Code ${version} on ${process.platform} ${process.arch}`);
const folders = makeFolders();
const profile = [`--user-data-dir=${folders.user}`, `--extensions-dir=${folders.extensions}`];
install(vscode, profile);
const log = createWriteStream(folders.log);
const failure = await runTests({
  vscodeExecutablePath: vscode,
  extensionDevelopmentPath: folders.tests,
  extensionTestsPath: join(folders.tests, 'suite.cjs'),
  extensionTestsEnv: { CAL_TEST_REPORT: folders.report },
  launchArgs: [folders.files, ...profile, '--disable-gpu'],
  stdout: log,
  stderr: log,
}).then(
  () => undefined,
  (error: Error) => error,
);
const report = existsSync(folders.report) ? readFileSync(folders.report, 'utf8') : '';
if (failure || !/^ok /m.test(report)) {
  console.log(readFileSync(folders.log, 'utf8').split('\n').slice(-40).join('\n'));
  console.log(failure?.message ?? 'no test has run');
  process.exitCode = 1;
}
console.log(`\n${report}`);
