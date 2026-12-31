// The rule file and the baseline of the project in the editor (specs/005: E1 to E7).
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, expect, test } from 'vitest';
import {
  type CodeAction,
  DiagnosticSeverity,
  type ProtocolConnection,
  type PublishDiagnosticsParams,
} from 'vscode-languageserver/node';
import type { ProjectSetting } from '@cal/core';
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
  async startWith(uris: string[]) {
    await this.editor.sendRequest('initialize', {
      processId: null,
      rootUri: null,
      capabilities: { workspace: { workspaceFolders: true } },
      workspaceFolders: uris.map((uri) => ({ uri, name: 'x' })),
    });
    await this.editor.sendNotification('initialized', {});
    await waitUntilRead(this.editor);
  }
  async removeFolder() {
    removeFolder(this.folders[0]);
    await this.editor.sendNotification('workspace/didChangeWatchedFiles', {
      changes: [{ uri: pathToFileURL(this.folders[0]).href, type: 3 }],
    });
  }
  path(folder = 0) {
    return join(this.folders[folder], 'cal-rules.yaml');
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
  /** Another file of the project, or undefined to delete it. */
  async saveOther(name: string, text: string | undefined, folder = 0) {
    const path = join(this.folders[folder], name);
    if (text === undefined) {
      rmSync(path);
    } else {
      writeFileSync(path, text);
    }
    await this.editor.sendNotification('workspace/didChangeWatchedFiles', {
      changes: [{ uri: pathToFileURL(path).href, type: text === undefined ? 3 : 2 }],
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

test('G12, F-TRN-1: a text that lacks a language is marked while somebody types, once the file names the languages', async () => {
  const opened = projectWith();
  await opened.start();
  const constant = "    VAR\r\n      Sunk@1000 : TextConst 'ENU=The boat has sunk.';\r\n\r\n    PROCEDURE";
  await opened.open('case.cal', codeunit(50000).replace('    PROCEDURE', constant));
  await opened.save('{ "rules": { "commit-in-loop": "off" } }');
  await opened.shows([ALWAYS, 'unused-global']);
  await opened.save('{ "rules": { "commit-in-loop": "off" }, "languages": ["ENU", "DEU"] }');
  await opened.shows(['missing-translation', ALWAYS, 'unused-global']);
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
  await opened.save('\ufeff{ "rules": ');
  await opened.marks(1);
  await opened.shows([ALWAYS]);
  await opened.remove();
  await opened.marks(0);
});

test('F-RUL-2: a mistake does not change the code page, and an index in the wrong one, until the file is right again', async () => {
  const opened = projectWith();
  writeFileSync(opened.path(), '{ "encoding": "cp852" }');
  await opened.start();
  await opened.save('{ "encoding": "cp852"');
  await opened.marks(1);
  await opened.save('{}');
  await opened.marks(0);
  expect(opened.encodings).toEqual(['cp852', 'cp852', null]);
});

test('E3: a byte order mark moves no mark', async () => {
  const opened = projectWith();
  writeFileSync(opened.path(), '\ufeff{ "rules": { "nope": "off" } }');
  await opened.start();
  await opened.marks(1);
  expect(opened.diagnostics(opened.uri())[0].range.start).toEqual({ line: 0, character: 13 });
});

test.each(['Cal-Rules.yaml', 'cal-rules.yml'])(
  'Q-COR-4: a file spelt otherwise, which the build server does not take, does not count and says so: %s',
  async (name) => {
    const opened = projectWith();
    const path = opened.path().replace('cal-rules.yaml', name);
    writeFileSync(path, '{}');
    await opened.start();
    await opened.open();
    const marks = () => opened.diagnostics(pathToFileURL(path).href).map(({ message }) => message);
    await expect.poll(marks, { timeout: 5000 }).toEqual([expect.stringContaining('has to be cal-rules.yaml')]);
    await opened.shows([ALWAYS]);
  },
);

test('F-RUL-2: the order of the folders decides, also when one is added in front', async () => {
  const opened = projectWith({ folders: 2 });
  const [first, second] = [0, 1].map((folder) => ({
    uri: opened.uri(folder).replace('/cal-rules.yaml', ''),
    name: 'x',
  }));
  writeFileSync(opened.path(0), '{}');
  writeFileSync(opened.path(1), `{ "rules": { "${RULE}": "off" } }`);
  opened.editor.onRequest('workspace/workspaceFolders', () => [first, second]);
  await opened.startWith([second.uri]);
  await opened.open();
  await opened.shows([ALWAYS]);
  await opened.editor.sendNotification('workspace/didChangeWorkspaceFolders', {
    event: { added: [first], removed: [] },
  });
  await opened.shows([ALWAYS, RULE]);
  await opened.marks(1, 1);
});

test('F-RUL-1: a folder that is deleted takes its rules along', async () => {
  const opened = projectWith();
  writeFileSync(opened.path(), '{}');
  await opened.start();
  await opened.open('untitled.cal');
  await opened.shows([ALWAYS, RULE], 'untitled.cal');
  await opened.removeFolder();
  await opened.shows([ALWAYS], 'untitled.cal');
});

test('F-RUL-2, F-WSP-4: only the files that the project names are read and judged', async () => {
  const opened = projectWith();
  const objects = opened.path().replace('cal-rules.yaml', 'Objects');
  const old = opened.path().replace('cal-rules.yaml', 'Old');
  for (const folder of [objects, old]) {
    mkdirSync(folder);
    writeFileSync(join(folder, 'one.cal'), codeunit(folder === old ? 50002 : 50001, 'One'));
  }
  const files = async () =>
    (await opened.editor.sendRequest<{ index: { files: number } }>('cal/state', {})).index.files;
  const reads = (count: number) => expect.poll(files, { timeout: 5000 }).toBe(count);
  writeFileSync(opened.path(), '{ "files": "Objects/*.cal" }');
  await opened.start();
  await reads(1);
  await opened.open('Old/one.cal', codeunit(50002));
  await opened.open('Objects/one.cal', codeunit(50001));
  await opened.shows([ALWAYS, RULE], 'Objects/one.cal');
  await opened.shows([ALWAYS], 'Old/one.cal');
  writeFileSync(join(old, 'two.cal'), codeunit(50003));
  writeFileSync(join(objects, 'two.cal'), codeunit(50004));
  await opened.editor.sendNotification('workspace/didChangeWatchedFiles', {
    changes: ['Old/two.cal', 'Objects/two.cal'].map((name) => ({ uri: opened.uriOf(name), type: 1 })),
  });
  await reads(2);
  await opened.save('{}');
  await reads(4);
  await opened.shows([ALWAYS, RULE], 'Old/one.cal');
  await opened.save('{ "files": ["Objects", "Object/*.cal"] }');
  await reads(2);
  await opened.marks(1);
  expect(opened.diagnostics(opened.uri())[0]).toMatchObject({
    range: { start: { line: 0, character: 23 }, end: { line: 0, character: 37 } },
    message: 'No C/AL file fits this.',
  });
  await opened.save('{ "files": ["Objects"] }');
  await opened.marks(0);
});

const write = (folder: string, name: string, id: number) => {
  mkdirSync(join(folder, name, '..'), { recursive: true });
  writeFileSync(join(folder, name), codeunit(id, `Case ${id}`));
};
const readFiles = async ({ editor }: Project) =>
  (await editor.sendRequest<{ index: { files: number } }>('cal/state', {})).index.files;

test('F-RUL-2: `files` speaks for the folder of its rule file, also when another file with the same words counts', async () => {
  const opened = projectWith({ folders: 2 });
  const folders = [0, 1].map((folder) => join(opened.path(folder), '..'));
  for (const [i, folder] of folders.entries()) {
    writeFileSync(opened.path(i), '{ "files": "Objects" }');
    write(folder, 'Objects/a.cal', 50100 + i);
    for (let n = 0; n < 2 + i; n++) {
      write(folder, `Old/${n}.cal`, 50200 + 10 * i + n);
    }
  }
  await opened.start();
  await expect.poll(() => readFiles(opened), { timeout: 5000 }).toBe(1 + 4);
  await opened.remove(0);
  await expect.poll(() => readFiles(opened), { timeout: 5000 }).toBe(3 + 1);
});

test('F-RUL-2: a mistake does not change which files are read', async () => {
  const opened = projectWith();
  write(join(opened.path(), '..'), 'Objects/a.cal', 50001);
  write(join(opened.path(), '..'), 'Old/a.cal', 50002);
  writeFileSync(opened.path(), '{ "files": "Objects" }');
  await opened.start();
  await opened.save('{ "files": "Objects"');
  await opened.marks(1);
  await waitUntilRead(opened.editor);
  expect(await readFiles(opened)).toBe(1);
});

test('Q-COR-4: a file spelt otherwise does not keep the right one of the next folder from counting', async () => {
  const opened = projectWith({ folders: 2 });
  writeFileSync(opened.path(0).replace('cal-rules', 'Cal-Rules'), '{}');
  writeFileSync(opened.path(1), '{}');
  await opened.start();
  await opened.open();
  await opened.shows([ALWAYS, RULE]);
  expect(opened.diagnostics(opened.uri(1))).toEqual([]);
});

test.each(['.history/a.cal', 'node_modules/a.cal', '../outside.cal', 'a.bak'])(
  'Q-COR-5: no code rule counts in %s, which the build server does not read',
  async (name) => {
    const opened = projectWith();
    writeFileSync(opened.path(), '{}');
    await opened.start();
    await opened.open(name);
    await opened.open('last.cal', codeunit(50001));
    await opened.shows([ALWAYS, RULE], 'last.cal');
    await opened.shows([ALWAYS], name);
  },
);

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
  expect(text).toContain('- 50000..50099');
  await opened.shows([ALWAYS, RULE]);
  expect(opened.diagnostics(opened.uri())).toEqual([]);
  await opened.save('{ "broken');
  expect(await create()).toEqual({ uri: opened.uri(), isNew: false });
  expect(readFileSync(opened.path(), 'utf8')).toBe('{ "broken');
});

test('F-RUL-10: the settings are listed, a change comes as edits, and a mistake has its place', async () => {
  const opened = projectWith();
  await opened.start();
  const ask = (name: string, params?: object) => opened.editor.sendRequest(`cal/ruleFile/${name}`, params);
  expect(await ask('find')).toBeNull();
  await ask('create');
  expect(await ask('find')).toBe(opened.uri());
  const text = '# ours\nencoding: auto\n';
  const { settings } = (await ask('settings', { text })) as { settings: ProjectSetting[] };
  expect(settings.find(({ path }) => path[0] === 'encoding')).toMatchObject({ written: 'auto', group: 'Project' });
  const range = { start: { line: 1, character: 0 }, end: { line: 2, character: 0 } };
  expect(await ask('change', { text, path: ['encoding'], value: 'cp852' })).toEqual({
    edits: [{ range, newText: 'encoding: cp852\n' }],
  });
  const wrong = text.replace('auto', 'cp1');
  const mark = { start: { line: 1, character: 10 }, end: { line: 1, character: 13 } };
  expect(await ask('settings', { text: wrong })).toMatchObject({
    range: mark,
    mistake: expect.stringContaining('cp852'),
  });
});

test('F-RUL-10: the file that counts is found, not one with a misspelt name', async () => {
  const opened = projectWith({ folders: 2 });
  writeFileSync(opened.path(0).replace('cal-rules', 'Cal-Rules'), '{}');
  await opened.start();
  expect(await opened.editor.sendRequest('cal/ruleFile/find')).toBeNull();
  writeFileSync(opened.path(1), '{}');
  expect(await opened.editor.sendRequest('cal/ruleFile/find')).toBe(opened.uri(1));
});

test('F-RUL-10: from what a rule finds the light bulb leads to that rule', async () => {
  const opened = projectWith();
  await opened.start();
  await opened.save('{}');
  await opened.open();
  await opened.shows([ALWAYS, RULE]);
  const uri = opened.uriOf('case.cal');
  const titles = async (code: string) => {
    const found = opened.diagnostics(uri).filter((problem) => problem.code === code);
    const context = { diagnostics: found };
    const params = { textDocument: { uri }, range: found[0].range, context };
    const actions = await opened.editor.sendRequest<CodeAction[]>('textDocument/codeAction', params);
    return actions.flatMap(({ command }) => (command ? [[command.command, ...(command.arguments ?? [])]] : []));
  };
  expect(await titles(RULE)).toEqual([['cal.projectSettings', RULE]]);
  expect(await titles(ALWAYS)).toEqual([]);
});

test('E4: without a folder on this computer nothing is written', async () => {
  const wasThere = existsSync('cal-rules.yaml'); // of somebody who tries the extension on this repository
  const opened = projectWith({ folders: 0 });
  await initialize(opened.editor, []);
  await opened.editor.sendNotification('initialized', {});
  expect(await opened.editor.sendRequest('cal/ruleFile/create')).toBeNull();
  expect(existsSync('cal-rules.yaml')).toBe(wasThere);
});

const BASELINE = 'cal-baseline.json';
const accepting = (codes: Record<string, Record<string, number>>) =>
  JSON.stringify({ version: 1, accepted: { 'Codeunit 50000': { go: codes } } });

test('E5, E7, F-RUL-4: what the baseline accepts is not shown, errors neither, until the file is gone', async () => {
  const opened = projectWith();
  writeFileSync(opened.path(), '{}');
  await opened.start();
  await opened.open();
  await opened.shows([ALWAYS, RULE]);
  await opened.saveOther(BASELINE, accepting({ [RULE]: { commit: 1 } }));
  await opened.shows([ALWAYS]);
  await opened.saveOther(BASELINE, accepting({ [RULE]: { commit: 1 }, [ALWAYS]: { nowhere: 1 } }));
  await opened.shows([]);
  await opened.saveOther(BASELINE, undefined);
  await opened.shows([ALWAYS, RULE]);
});

test('E6: one more than accepted is shown, and it is the last one', async () => {
  const opened = projectWith();
  writeFileSync(opened.path(), '{}');
  await opened.start();
  const text = codeunit(50000).replace('COMMIT;', 'COMMIT; COMMIT;');
  await opened.open('case.cal', text);
  await opened.saveOther(BASELINE, accepting({ [RULE]: { commit: 1 } }));
  await opened.shows([ALWAYS, RULE]);
  const [, commit] = opened.diagnostics(opened.uriOf('case.cal'));
  expect(commit.range.start.character).toBe('        COMMIT; '.length);
});

test('E5: an accepted error of syntax is left out as well', async () => {
  const opened = projectWith();
  await opened.start();
  const text = codeunit(50000).replace('Nowhere := 1;', 'IF TRUE EXIT;');
  await opened.open('case.cal', text);
  const uri = opened.uriOf('case.cal');
  await expect.poll(() => opened.diagnostics(uri), { timeout: 5000 }).toHaveLength(1);
  const [{ code, range }] = opened.diagnostics(uri);
  const marked = text.split('\r\n')[range.start.line].slice(range.start.character, range.end.character);
  await opened.saveOther(BASELINE, accepting({ [`${code}`]: { [marked.trim().toLowerCase()]: 1 } }));
  await opened.shows([]);
});

test('F-RUL-4: a mistake in the baseline is marked, and what was accepted before stays accepted meanwhile', async () => {
  const opened = projectWith();
  writeFileSync(opened.path(), '{}');
  await opened.start();
  await opened.open();
  await opened.saveOther(BASELINE, accepting({ [RULE]: { commit: 1 } }));
  await opened.shows([ALWAYS]);
  await opened.saveOther(BASELINE, '<<<<<<< HEAD\n{ "version": 1 }');
  await expect.poll(() => opened.diagnostics(opened.uriOf(BASELINE)), { timeout: 5000 }).toHaveLength(1);
  await opened.shows([ALWAYS]);
  await opened.saveOther(BASELINE, '{ "version": 1, "accepted": {} }');
  await expect.poll(() => opened.diagnostics(opened.uriOf(BASELINE)), { timeout: 5000 }).toHaveLength(0);
  await opened.shows([ALWAYS, RULE]);
});

test('F-RUL-4: with several folders the baseline beside the rule file counts', async () => {
  const opened = projectWith({ folders: 2 });
  writeFileSync(opened.path(1), '{}');
  await opened.start();
  await opened.open();
  await opened.saveOther(BASELINE, accepting({ [RULE]: { commit: 1 } }), 0);
  await opened.shows([ALWAYS, RULE]);
  await opened.saveOther(BASELINE, accepting({ [RULE]: { commit: 1 } }), 1);
  await opened.shows([ALWAYS]);
});

test('F-RUL-4: a baseline with capital letters in its name counts on no system, because Linux would not find it', async () => {
  const opened = projectWith();
  writeFileSync(opened.path(), '{}');
  await opened.start();
  await opened.open();
  const name = 'Cal-Baseline.json';
  await opened.saveOther(name, accepting({ [RULE]: { commit: 1 } }));
  await expect.poll(() => opened.diagnostics(opened.uriOf(name)), { timeout: 5000 }).toHaveLength(1);
  await opened.shows([ALWAYS, RULE]);
});
