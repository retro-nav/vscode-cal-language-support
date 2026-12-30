// The rule file of the project in the editor (specs/005: E1 to E4).
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, expect, test } from 'vitest';
import { DiagnosticSeverity, type ProtocolConnection, type PublishDiagnosticsParams } from 'vscode-languageserver/node';
import {
  connectEditor,
  initialize,
  makeTemporaryFolder,
  openDocument,
  removeFolder,
  waitUntilRead,
  withCrLf,
} from './editor.ts';

const codeunit = (id: number, name = 'Case') =>
  withCrLf(`OBJECT Codeunit ${id} ${name}
{
  CODE
  {
    PROCEDURE Go@1();
    BEGIN
      Nowhere := 1;
      REPEAT
        COMMIT;
      UNTIL FALSE;
    END;

    BEGIN
    END.
  }
}
`);
const RULE = 'commit-in-loop';
const ALWAYS = 'unknown-name';

/** An editor with these folders, which holds `case.cal` open. */
class Project {
  readonly editor: ProtocolConnection = connectEditor();
  readonly encodings: (string | null)[] = [];
  private readonly folders: string[];
  private readonly published = new Map<string, PublishDiagnosticsParams>();

  constructor(folders: number) {
    this.folders = Array.from({ length: folders }, makeTemporaryFolder);
    this.editor.onNotification('textDocument/publishDiagnostics', (params: PublishDiagnosticsParams) => {
      this.published.set(params.uri, params);
    });
    this.editor.onNotification('cal/encoding', ({ encoding }: { encoding: string | null }) => {
      this.encodings.push(encoding);
    });
    this.editor.listen();
  }

  async start() {
    await initialize(this.editor, this.folders);
    await this.editor.sendNotification('initialized', {});
    await waitUntilRead(this.editor);
  }
  path(folder = 0) {
    return join(this.folders[folder], 'cal-rules.json');
  }
  uri(folder = 0) {
    return pathToFileURL(this.path(folder)).href;
  }
  async save(text: string, folder = 0) {
    writeFileSync(this.path(folder), text);
    await this.changed(folder, 2);
  }
  async remove(folder = 0) {
    rmSync(this.path(folder));
    await this.changed(folder, 3);
  }
  private changed(folder: number, type: number) {
    return this.editor.sendNotification('workspace/didChangeWatchedFiles', {
      changes: [{ uri: this.uri(folder), type }],
    });
  }
  configure(cal: object) {
    return this.editor.sendNotification('workspace/didChangeConfiguration', { settings: { cal } });
  }
  open(name = 'case.cal', text = codeunit(50000)) {
    return openDocument(this.editor, this.uriOf(name), text);
  }
  uriOf(name: string) {
    return pathToFileURL(join(this.folders[0], name)).href;
  }
  diagnostics(uri: string) {
    return this.published.get(uri)?.diagnostics ?? [];
  }
  shows(codes: string[], name = 'case.cal') {
    return expect
      .poll(() => this.diagnostics(this.uriOf(name)).map(({ code }) => code), { timeout: 5000 })
      .toEqual(codes);
  }
  marks(count: number, folder = 0) {
    return expect.poll(() => this.diagnostics(this.uri(folder)), { timeout: 5000 }).toHaveLength(count);
  }
  end() {
    this.editor.dispose();
    this.folders.forEach(removeFolder);
  }
}

let project: Project | undefined;
function projectWith({ folders = 1 } = {}): Project {
  project = new Project(folders);
  return project;
}
afterEach(() => project?.end());

test('E1, E2, F-RUL-1, F-RUL-2: rules count as the file says, as soon as it is saved, and no longer when it is gone', async () => {
  const opened = projectWith();
  await opened.start();
  await opened.open();
  await opened.shows([ALWAYS]);
  await opened.save('{}');
  await opened.shows([ALWAYS, RULE]);
  const severity = () => opened.diagnostics(opened.uriOf('case.cal')).at(-1)?.severity;
  expect(severity()).toBe(DiagnosticSeverity.Information);
  await opened.save(`{ "rules": { "${RULE}": "error" } }`);
  await expect.poll(severity, { timeout: 5000 }).toBe(DiagnosticSeverity.Error);
  await opened.save('{ "numberRanges": ["60000..69999"] }');
  await opened.shows([ALWAYS]);
  await opened.save('{}');
  await opened.shows([ALWAYS, RULE]);
  await opened.remove();
  await opened.shows([ALWAYS]);
});

test('E2: a file that is there from the start counts, and before the settings of the editor', async () => {
  const opened = projectWith();
  writeFileSync(opened.path(), '{ "tests": { "numberRanges": ["1"] }, "encoding": "cp852" }');
  await opened.start();
  await opened.open();
  await opened.shows([ALWAYS, RULE]);
  expect(opened.encodings).toEqual(['cp852']);
  // The file names the numbers of test code, so these do not count; tags it does not name, so these do.
  await opened.configure({ tests: { numberRanges: ['50000'] }, encoding: 'cp1' });
  await opened.open('other.cal', codeunit(50001));
  await opened.shows([ALWAYS, RULE], 'other.cal');
  await opened.configure({ numberRanges: ['50001'] });
  await opened.shows([ALWAYS]);
  await opened.shows([ALWAYS, RULE], 'other.cal');
});

test('Q-COR-5, F-DIA-6: a setting of the editor switches off errors, but no code rule', async () => {
  const opened = projectWith();
  writeFileSync(opened.path(), '{}');
  await opened.start();
  await opened.configure({ problems: { off: [ALWAYS, RULE] } });
  await opened.open();
  await opened.shows([RULE]);
});

test('E3: mistakes are marked in the file; until they are repaired no rule counts, and nothing else suffers', async () => {
  const opened = projectWith();
  writeFileSync(opened.path(), '{\r\n  "rules": { "comit-in-loop": "off" }\r\n}');
  await opened.start();
  await opened.open();
  await opened.marks(1);
  expect(opened.diagnostics(opened.uri())[0]).toMatchObject({
    severity: DiagnosticSeverity.Error,
    range: { start: { line: 1, character: 13 }, end: { line: 1, character: 28 } },
    message: "There is no rule 'comit-in-loop'.",
  });
  await opened.shows([ALWAYS]);
  await opened.save('{ "rules": { "commit-in-loop": "warning" } }');
  await opened.marks(0);
  await opened.shows([ALWAYS, RULE]);
  await opened.save('{ "rules": ');
  await opened.marks(1);
  await opened.shows([ALWAYS]);
  await opened.remove();
  await opened.marks(0);
});

test('E3, E9: a rule file that cannot be read is marked, too', async () => {
  const opened = projectWith();
  mkdirSync(opened.path());
  await opened.start();
  await opened.marks(1);
  expect(opened.diagnostics(opened.uri())[0].message).toMatch(/cannot be read/);
});

test('F-RUL-2: of several folders the first file counts, and the others say so', async () => {
  const opened = projectWith({ folders: 2 });
  writeFileSync(opened.path(1), '{}');
  await opened.start();
  await opened.open();
  await opened.shows([ALWAYS, RULE]);
  await opened.save(`{ "rules": { "${RULE}": "off" } }`, 0);
  await opened.shows([ALWAYS]);
  await opened.marks(1, 1);
  expect(opened.diagnostics(opened.uri(1))[0].message).toContain(opened.path(0));
  await opened.remove(0);
  await opened.marks(0, 1);
  await opened.shows([ALWAYS, RULE]);
});

test('E4, F-RUL-3: the action writes the file with what is set now, and never touches one that exists', async () => {
  const opened = projectWith();
  await opened.start();
  await opened.open();
  await opened.configure({ numberRanges: ['50000..50099'] });
  const create = () => opened.editor.sendRequest('cal/ruleFile/create');
  expect(await create()).toEqual({ uri: opened.uri(), isNew: true });
  const text = readFileSync(opened.path(), 'utf8');
  expect(text).toContain('"50000..50099"');
  await opened.shows([ALWAYS, RULE]);
  expect(opened.diagnostics(opened.uri())).toEqual([]);
  await opened.save('{ "broken');
  expect(await create()).toEqual({ uri: opened.uri(), isNew: false });
  expect(readFileSync(opened.path(), 'utf8')).toBe('{ "broken');
});

test('E4: without a folder on this computer nothing is written', async () => {
  const opened = projectWith({ folders: 0 });
  await initialize(opened.editor, []);
  await opened.editor.sendNotification('initialized', {});
  expect(await opened.editor.sendRequest('cal/ruleFile/create')).toBeNull();
  expect(existsSync('cal-rules.json')).toBe(false);
});
