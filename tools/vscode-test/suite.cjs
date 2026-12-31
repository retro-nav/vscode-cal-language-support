// Runs inside VS Code against the installed package: what a user sees, through the real protocol.
const vscode = require('vscode');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const folder = () => vscode.workspace.workspaceFolders[0].uri;
const file = (name) => vscode.Uri.joinPath(folder(), name);
/** The open document of a file. By its whole address: in a path alone, Windows has `C:` in one place and `c:` in another. */
const documentOf = (uri) =>
  vscode.workspace.textDocuments.find((document) => document.uri.toString() === uri.toString());
const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));
const LONGEST_WAIT_MS = 60_000;
/** Asks until there is an answer that counts as true, and returns it. */
async function until(what, probe) {
  const end = Date.now() + LONGEST_WAIT_MS;
  for (;;) {
    const result = await probe();
    if (result) {
      return result;
    }
    if (Date.now() > end) {
      const shown = vscode.languages
        .getDiagnostics()
        .flatMap(([uri, found]) => found.map(({ message }) => `${uri.path}: ${message}`));
      throw new Error(`never happened: ${what}; problems: ${shown.join(' | ')}`);
    }
    await sleep(100);
  }
}
/** VS Code may still hold the text of a file that an earlier test has deleted, and on a Mac nobody may tell it about the new one. */
async function writeAnew(uri, text) {
  fs.writeFileSync(uri.fsPath, text);
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri));
  await vscode.commands.executeCommand('workbench.action.files.revert'); // reads it again
  assert.equal(documentOf(uri).getText(), text);
}
const symbols = (uri) =>
  until('outline', async () => {
    const found = await vscode.commands.executeCommand('vscode.executeDocumentSymbolProvider', uri);
    return found?.length && found;
  });
const names = (list) => list.flatMap((symbol) => [symbol.name, ...names(symbol.children)]);

const tests = {
  'the extension is installed from its package'() {
    assert.ok(vscode.extensions.getExtension('retro-nav.cal-language'));
  },
  async 'F-WSP-3: a .txt with an object header becomes C/AL, a letter does not'() {
    const page = await vscode.workspace.openTextDocument(file('page.txt'));
    await until('language', () => documentOf(page.uri)?.languageId === 'cal');
    const letter = await vscode.workspace.openTextDocument(file('letter.txt'));
    await sleep(500);
    assert.equal(letter.languageId, 'plaintext');
  },
  async 'F-WSP-3: .cal, .txt and .nav in upper and lower case, also after a blank line; other contents stay alone'() {
    const source = fs.readFileSync(file('page.txt').fsPath);
    const letter = fs.readFileSync(file('letter.txt').fsPath);
    const made = [];
    const make = (name, bytes) => {
      const uri = file(name);
      fs.writeFileSync(uri.fsPath, bytes);
      made.push(uri);
      return uri;
    };
    try {
      for (const [n, extension] of ['cal', 'CAL', 'txt', 'TXT', 'nav', 'NAV', 'Nav'].entries()) {
        for (const [i, bytes] of [source, Buffer.concat([Buffer.from('\r\n'), source])].entries()) {
          const uri = make(`kind-${n}-${i}.${extension}`, bytes);
          await vscode.workspace.openTextDocument(uri);
          await until(`C/AL for ${uri.path}`, () => documentOf(uri)?.languageId === 'cal');
          assert.ok(names(await symbols(uri)).includes('Page 50000 Case'), uri.path);
        }
      }
      for (const name of ['other.txt', 'other-upper.TXT', 'other.nav', 'other-upper.NAV']) {
        const doc = await vscode.workspace.openTextDocument(make(name, letter));
        await sleep(300);
        assert.equal(doc.languageId, 'plaintext', name);
      }
    } finally {
      for (const uri of made) {
        fs.rmSync(uri.fsPath);
      }
    }
  },
  async 'F-WSP-4: the workspace is read, and followed when files come and go'() {
    const state = async () => {
      await vscode.commands.executeCommand('cal.reportProblem');
      const { state } = JSON.parse(await vscode.env.clipboard.readText());
      await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
      return state.index;
    };
    const reach = (files) =>
      until(`${files} files`, async () => {
        const index = await state();
        return index.state === 'ready' && index.files === files && index;
      });
    const files = 5; // the letter is no C/AL
    assert.ok((await reach(files)).objects >= files);
    fs.mkdirSync(file('extra').fsPath);
    fs.copyFileSync(file('page.txt').fsPath, file('extra/one.TXT').fsPath);
    await reach(files + 1);
    fs.renameSync(file('extra').fsPath, file('moved').fsPath);
    await sleep(1000);
    await reach(files + 1);
    fs.rmSync(file('moved').fsPath, { recursive: true });
    await reach(files);
  },
  'F-WSP-12: names from objects of others are in italics'() {
    assert.equal(
      vscode.workspace.getConfiguration('editor').get('semanticTokenColorCustomizations').rules['*.outside:cal'].italic,
      true,
    );
    assert.deepEqual(vscode.workspace.getConfiguration('cal').get('numberRanges'), []);
  },
  async 'F-NAV-6: outline'() {
    assert.deepEqual(names(await symbols(file('page.txt'))), [
      'Page 50000 Case',
      'ACTIONS',
      'ActionItems',
      'Post',
      'OnAction',
      'CONTROLS',
      'ContentArea',
    ]);
  },
  async 'Q-COR-4: a path with spaces, signs and letters'() {
    const uri = file('Größe, 100%/cp1252.TXT');
    await vscode.workspace.openTextDocument(uri);
    assert.ok(names(await symbols(uri)).includes('Code'));
  },
  async 'Q-COR-4: a file that is opened with a large drive letter is the same file'() {
    const small = file('names.cal');
    const large = vscode.Uri.file(small.fsPath.replace(/^[a-z]:/, (drive) => drive.toUpperCase()));
    const text = (await vscode.workspace.openTextDocument(large)).getText();
    assert.ok(text.includes('OBJECT Table 50003 Owner'));
    const found = await until('the table', async () => {
      const symbols = await vscode.commands.executeCommand('vscode.executeWorkspaceSymbolProvider', 't50003');
      return symbols.length && symbols;
    });
    assert.deepEqual(
      found.map(({ location }) => location.uri.fsPath),
      [small.fsPath],
    );
  },
  async 'F-DIA-1: one error at the semicolon, gone when it is removed'() {
    const uri = file('else.cal');
    const editor = await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri));
    const syntaxErrors = () =>
      vscode.languages.getDiagnostics(uri).filter(({ code }) => code.value === 'semicolon-before-else');
    const [error] = await until('error', () => syntaxErrors().length && syntaxErrors());
    assert.equal(syntaxErrors().length, 1);
    assert.equal(editor.document.getText(error.range), ';');
    await editor.edit((edit) => edit.delete(error.range));
    // Afterwards the names in the statement are looked at, which nobody has declared.
    await until('no error', () => syntaxErrors().length === 0);
    await vscode.commands.executeCommand('undo');
    await until('error again', () => syntaxErrors().length === 1);
    await vscode.commands.executeCommand('workbench.action.files.revert');
  },
  async 'F-EDT-1, F-EDT-2: folding and selection'() {
    const uri = file('page.txt');
    const folds = await vscode.commands.executeCommand('vscode.executeFoldingRangeProvider', uri);
    assert.ok(folds.some((fold) => fold.start === 0) && folds.length > 4);
    const doc = await vscode.workspace.openTextDocument(uri);
    const at = doc.positionAt(doc.getText().indexOf('x := 1'));
    const [selection] = await vscode.commands.executeCommand('vscode.executeSelectionRangeProvider', uri, [at]);
    assert.equal(doc.getText(selection.range), 'x');
    assert.equal(doc.getText(selection.parent.range), 'x := 1');
  },
  async 'A10: a file in code page 850 is shown right, and saving an edit changes only that edit'() {
    const uri = file('cp850.cal');
    const before = fs.readFileSync(uri.fsPath);
    const editor = await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri));
    assert.equal(editor.document.encoding, 'cp850');
    assert.ok(editor.document.getText().includes('Größe Åse'));
    const at = editor.document.getText().indexOf('Code20');
    const position = editor.document.positionAt(at);
    await editor.edit((edit) => edit.replace(new vscode.Range(position, position.translate(0, 6)), 'Code30'));
    assert.ok(await editor.document.save());
    const wanted = Buffer.from(before);
    wanted.write('Code30', at, 'latin1');
    assert.deepEqual(fs.readFileSync(uri.fsPath), wanted);
  },
  async "A10: with the code page set, a .txt is read in it too, and nobody else's .txt is claimed"() {
    const uri = file('Größe, 100%/cp1252.TXT');
    const copy = file('second.txt');
    fs.copyFileSync(uri.fsPath, copy.fsPath);
    const settings = vscode.workspace.getConfiguration('cal');
    await settings.update('encoding', 'windows1252', vscode.ConfigurationTarget.Workspace);
    try {
      await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(copy));
      const doc = await until('right encoding', () => {
        const document = documentOf(copy);
        return document?.languageId === 'cal' && document.encoding === 'windows1252' && document;
      });
      await until('right letters', () => doc.getText().includes('Größe') && !doc.getText().includes('\ufffd')); // the text follows the encoding a moment later
      assert.equal(vscode.workspace.getConfiguration('files').inspect('associations').workspaceValue, undefined);
    } finally {
      await settings.update('encoding', undefined, vscode.ConfigurationTarget.Workspace);
      fs.rmSync(copy.fsPath);
    }
  },
  async 'A10: a .txt that VS Code opens in the right code page stays in it when it becomes C/AL'() {
    const copy = file('third.txt');
    const target = vscode.ConfigurationTarget.Workspace;
    const set = async (encoding) => {
      await vscode.workspace.getConfiguration('files').update('encoding', encoding, target);
      await vscode.workspace.getConfiguration('cal').update('encoding', encoding, target);
    };
    fs.copyFileSync(file('Größe, 100%/cp1252.TXT').fsPath, copy.fsPath);
    await set('windows1252');
    try {
      await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(copy));
      await until('C/AL', () => documentOf(copy)?.languageId === 'cal');
      await sleep(2000); // by then VS Code has opened it again in its own setting for C/AL
      await until('right letters', () => documentOf(copy)?.getText().includes('Größe'));
      assert.equal(documentOf(copy).encoding, 'windows1252');
    } finally {
      await set(undefined);
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      fs.rmSync(copy.fsPath);
    }
  },
  async 'F-WSP-2: VS Code knows every code page that the setting offers'() {
    const offered = vscode.extensions
      .getExtension('retro-nav.cal-language')
      .packageJSON.contributes.configuration[0].properties['cal.encoding'].enum.filter(
        (encoding) => encoding !== 'auto',
      );
    const unknown = [];
    for (const encoding of offered) {
      const name = file(`page-${encoding}.cal`);
      fs.copyFileSync(file('page.txt').fsPath, name.fsPath);
      if ((await vscode.workspace.openTextDocument(name, { encoding })).encoding !== encoding) {
        unknown.push(encoding);
      }
      fs.rmSync(name.fsPath);
    }
    assert.deepEqual(unknown, []);
  },
  async 'F-EDT-3: commenting a line'() {
    const editor = await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(file('else.cal')));
    const line = editor.document
      .getText()
      .split('\n')
      .findIndex((text) => text.includes('w := 1'));
    editor.selection = new vscode.Selection(line, 6, line, 6);
    await vscode.commands.executeCommand('editor.action.commentLine');
    assert.match(editor.document.lineAt(line).text, /^ {6}\/\/ w := 1;/);
    await vscode.commands.executeCommand('workbench.action.files.revert');
  },
  async 'F-REF-1, FMT-060: a rename changes files that nobody has open, each in its own encoding'() {
    const object = (header, body) =>
      [header, '{', '  CODE', '  {', ...body, '    BEGIN', '    END.', '  }', '}', ''].join('\r\n');
    const caller = (id) =>
      object(`OBJECT Codeunit ${id} Größe ${id}`, [
        '    PROCEDURE Go@1();',
        '    VAR',
        '      Ship@1000 : Codeunit 50090;',
        '    BEGIN',
        '      Ship.Launch; // Größe',
        '    END;',
        '',
      ]);
    const cp850 = (text) => Buffer.from(text.replaceAll('ö', '\x94').replaceAll('ß', '\xe1'), 'latin1');
    const contents = {
      'ship.cal': cp850(
        object('OBJECT Codeunit 50090 Ship', ['    PROCEDURE Launch@1();', '    BEGIN', '    END;', '']),
      ),
      'caller-850.txt': cp850(caller(50091)),
      'caller-utf8.txt': Buffer.from(caller(50092), 'utf8'),
    };
    const state = async () => {
      const uri = file('ship.cal');
      const edit = await vscode.commands
        .executeCommand('vscode.executeDocumentRenameProvider', uri, new vscode.Position(4, 16), 'Set Sail')
        .then(undefined, () => undefined);
      return edit?.entries().length === 3 && edit;
    };
    try {
      for (const [name, bytes] of Object.entries(contents)) {
        fs.writeFileSync(file(name).fsPath, bytes);
      }
      await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(file('ship.cal')));
      const edit = await until('rename in three files', state);
      const applied = vscode.workspace.applyEdit(edit, { isRefactoring: true });
      await until('the preview is accepted', async () => {
        await vscode.commands.executeCommand('refactorPreview.apply').then(undefined, () => {});
        return Promise.race([applied, sleep(200)]);
      });
      await vscode.workspace.saveAll(false);
      await until('the files are saved', () => fs.readFileSync(file('caller-utf8.txt').fsPath).includes('Set Sail'));
      for (const [name, bytes] of Object.entries(contents)) {
        const expected = bytes.toString('latin1').replaceAll('Launch', '"Set Sail"');
        assert.equal(fs.readFileSync(file(name).fsPath, 'latin1'), expected, name);
      }
    } finally {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      for (const name of Object.keys(contents)) {
        fs.rmSync(file(name).fsPath);
      }
    }
  },
  async 'F-REF-1, FMT-060: a rename is refused when an open file cannot hold the letters of the new name'() {
    const text = [
      'OBJECT Codeunit 50093 Ship',
      '{',
      '  CODE',
      '  {',
      '    PROCEDURE Launch@1();',
      '    BEGIN',
      '    END;',
    ]
      .concat('', '    BEGIN', '    END.', '  }', '}', '')
      .join('\r\n');
    const uri = file('letters.cal');
    const rename = (name) =>
      vscode.commands.executeCommand('vscode.executeDocumentRenameProvider', uri, new vscode.Position(4, 16), name);
    fs.writeFileSync(uri.fsPath, text, 'latin1');
    try {
      const document = await vscode.workspace.openTextDocument(uri);
      await vscode.window.showTextDocument(document);
      assert.equal(document.encoding, 'cp850');
      await until('a name that cp850 can hold', async () => {
        const edit = await rename('Größe').then(undefined, () => undefined);
        return edit?.entries().length === 1;
      });
      await assert.rejects(rename('Łódź'), /letters\.cal is open as cp850, which has no Ł ź\./);
      assert.equal(document.isDirty, false);
    } finally {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      fs.rmSync(uri.fsPath);
    }
  },
  async 'F-WSP-2: the button of the warning opens the file again in the right encoding, and leaves the file alone'() {
    const copy = file('wrong.cal');
    const bytes = Buffer.from(fs.readFileSync(file('page.txt').fsPath, 'latin1').replace('Post', 'Größe'), 'utf8');
    fs.writeFileSync(copy.fsPath, bytes);
    const now = () => documentOf(copy);
    try {
      await vscode.commands.executeCommand('notifications.clearAll');
      await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(copy));
      assert.equal(now().encoding, 'cp850'); // how C/SIDE writes; this file was saved by another tool
      assert.ok(!now().getText().includes('Größe'));
      await until('right letters after the button', async () => {
        await vscode.commands.executeCommand('notification.acceptPrimaryAction');
        return now()?.encoding === 'utf8';
      });
      await until('right letters', () => now().getText().includes('Größe')); // a moment after the encoding
      assert.ok(!now().isDirty);
      assert.deepEqual(fs.readFileSync(copy.fsPath), bytes);
    } finally {
      fs.rmSync(copy.fsPath);
    }
  },
  async 'F-EDT-3: typing indents after BEGIN, goes back at END, and closes brackets'() {
    const editor = await vscode.window.showTextDocument(
      await vscode.workspace.openTextDocument({ language: 'cal', content: '' }),
    );
    const type = async (text) => {
      for (const character of text) {
        await vscode.commands.executeCommand('type', { text: character });
      }
    };
    const text = () => editor.document.getText().replace(/\r/g, '');
    await type('BEGIN\n');
    await sleep(1000); // the colours tell VS Code what is a comment, and they come a moment later
    await type('f(');
    assert.equal(text(), 'BEGIN\n  f()');
    await type(');\n');
    await sleep(500);
    await type('END;');
    assert.equal(text(), 'BEGIN\n  f();\nEND;');
    await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
  },
  async 'F-HOV-1, F-NAV-1, F-INL-1, F-HL-2, F-NAV-5: hover, definition, hints, colours and occurrences reach the editor'() {
    const uri = file('names.cal');
    const editor = await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri));
    const doc = editor.document;
    const request = (what, ...more) => vscode.commands.executeCommand(`vscode.${what}`, uri, ...more);
    const all = new vscode.Range(0, 0, doc.lineCount, 0);
    const on = (row, word) => doc.positionAt(doc.getText().indexOf(row) + row.indexOf(word) + 1);
    const at = on('Owner.SETRANGE(Name', 'Name');
    const [hover] = await until('hover', async () => {
      const found = await request('executeHoverProvider', at);
      return found.length && found;
    });
    assert.match(hover.contents[0].value, /Field 1 of table 50003 \*\*Owner\*\*/);
    const [definition] = await request('executeDefinitionProvider', at);
    assert.equal(doc.getText(definition.range ?? definition.targetSelectionRange), 'Name');
    const hints = await request('executeInlayHintProvider', all);
    assert.ok(
      hints.some(
        (hint) =>
          (typeof hint.label === 'string' ? hint.label : hint.label[0].value) === 'Owner' &&
          hint.position.line === on('Owner@1', 'Owner').line,
      ),
    );
    const { data } = await request('provideDocumentRangeSemanticTokens', all);
    assert.ok(data.length > 50);
    assert.equal(vscode.workspace.getConfiguration('editor', doc).get('semanticHighlighting.enabled'), true);
    const marks = await request('executeDocumentHighlights', on('Owner@1', 'Owner'));
    assert.deepEqual(
      marks.map((mark) => doc.getText(mark.range)),
      ['Owner', 'Owner'],
    );
    const uses = await request('executeReferenceProvider', at);
    assert.deepEqual(
      uses.map((use) => doc.getText(use.range)),
      ['Name', 'Name'],
    ); // the declaration and the call
    const list = await request('executeCompletionItemProvider', at);
    assert.deepEqual(
      list.items.map((item) => item.label.label ?? item.label),
      ['Name'],
    ); // the only field of the table
    const found = await vscode.commands.executeCommand('vscode.executeWorkspaceSymbolProvider', 't50003');
    assert.equal(found[0].name, 'Table 50003 Owner');
  },
  async 'E3, F-RUL-10: a rule is changed from the list, and a mistake in the rule file is marked once'() {
    const uri = file('cal-rules.yaml');
    const source = fs
      .readFileSync(file('else.cal').fsPath, 'latin1')
      .replace('w := 1;', "MESSAGE('%1');")
      .replace('50000', '50077');
    const ruled = file('ruled.cal');
    const codes = () => vscode.languages.getDiagnostics(ruled).map(({ code }) => code.value ?? code);
    try {
      fs.writeFileSync(ruled.fsPath, source, 'latin1');
      await vscode.workspace.openTextDocument(ruled);
      await until('the errors', () => codes().length);
      assert.ok(!codes().includes('placeholder-without-value'));
      // The command asks before it writes the first file, and VS Code shows no such question in tests.
      fs.writeFileSync(uri.fsPath, '# ours\nrules:\n  commit-in-loop: warning\n');
      void vscode.commands.executeCommand('cal.projectSettings', 'commit-in-loop');
      await until('the rule in the file', async () => {
        await vscode.commands.executeCommand('workbench.action.quickOpenSelectPrevious'); // from `warning` to `hint`
        await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
        return fs.readFileSync(uri.fsPath, 'utf8') === '# ours\nrules:\n  commit-in-loop: hint\n';
      });
      const editor = await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri));
      assert.equal(editor.document.uri.toString(), uri.toString());
      assert.equal(editor.document.languageId, 'yaml');
      await until('the rule counts', () => codes().includes('placeholder-without-value'));
      const text = editor.document.getText();
      const at = editor.document.positionAt(text.indexOf('commit-in-loop: hint'));
      assert.deepEqual(vscode.languages.getDiagnostics(uri), []);
      const word = new vscode.Range(at, at.translate(0, 'commit-in-loop'.length));
      await editor.edit((edit) => edit.replace(word, 'comit-in-loop'));
      await editor.document.save();
      const marks = await until('the mark', () => {
        const found = vscode.languages.getDiagnostics(uri);
        return found.length && found;
      });
      await sleep(1000); // whoever else judges the file has had its time
      assert.deepEqual(
        vscode.languages.getDiagnostics(uri).map(({ message }) => message),
        ["There is no rule 'comit-in-loop'."],
      );
      assert.equal(editor.document.getText(marks[0].range), 'comit-in-loop');
      await until('no rule counts', () => !codes().includes('placeholder-without-value'));
    } finally {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      for (const made of [uri, ruled]) {
        fs.rmSync(made.fsPath, { force: true });
      }
    }
  },
  async 'F-RUL-10: a command writes what is set into the rule file, and leaves the rest as it is'() {
    const uri = file('cal-rules.yaml');
    const settings = vscode.workspace.getConfiguration('cal');
    const target = vscode.ConfigurationTarget.Workspace;
    try {
      await settings.update('numberRanges', ['50000..59999'], target);
      await sleep(500); // no file yet, so the change itself writes nothing
      assert.ok(!fs.existsSync(uri.fsPath));
      const first = '# ours\ncompleteWorkspace: true\nnumberRanges: [1..2]\n';
      await writeAnew(uri, first);
      await vscode.commands.executeCommand('cal.writeSettings');
      assert.equal(
        fs.readFileSync(uri.fsPath, 'utf8'),
        '# ours\ncompleteWorkspace: true\nnumberRanges: [50000..59999]\n',
      );
      assert.equal(vscode.window.activeTextEditor?.document.uri.toString(), uri.toString());
    } finally {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      fs.rmSync(uri.fsPath, { force: true });
      await settings.update('numberRanges', undefined, target);
    }
  },
  async 'F-RUL-10: what is changed on the settings page is written into the rule file, and other settings are not'() {
    const uri = file('cal-rules.yaml');
    const settings = vscode.workspace.getConfiguration('cal');
    const target = vscode.ConfigurationTarget.Workspace;
    const holds = (text) => until(text, () => fs.readFileSync(uri.fsPath, 'utf8') === text);
    try {
      const first = '# ours\nnumberRanges: [50000..50010]\n';
      await writeAnew(uri, first);
      await until('the window in front', () => vscode.window.state.focused);
      await settings.update('numberRanges', ['50000..59999', '70000'], target);
      await holds('# ours\nnumberRanges: [50000..59999, "70000"]\n');
      await settings.update('hints.optionNumbers', true, target);
      await settings.update('tests.versionTags', ['MYTEST'], target);
      await holds('# ours\nnumberRanges: [50000..59999, "70000"]\ntests:\n  versionTags:\n    - MYTEST\n');
    } finally {
      fs.rmSync(uri.fsPath, { force: true });
      for (const name of ['numberRanges', 'hints.optionNumbers', 'tests.versionTags']) {
        await settings.update(name, undefined, target);
      }
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    }
  },
  async 'F-RUL-8: the command checks files that nobody has opened, and shows what is new among the problems'() {
    const uri = file('cal-rules.yaml');
    const checked = file('checked.cal');
    const source = fs.readFileSync(file('else.cal').fsPath, 'latin1').replace('50000', '50078');
    const problems = () => vscode.languages.getDiagnostics(checked);
    try {
      fs.writeFileSync(uri.fsPath, '{}');
      fs.writeFileSync(checked.fsPath, source, 'latin1');
      await sleep(1000); // the editor says that there are new files
      void vscode.commands.executeCommand('cal.checkProject'); // ends when its message is answered
      await until('the problems of a closed file', () => problems().length);
      await vscode.commands.executeCommand('notifications.clearAll');
      await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(checked));
      await until('the problems of the open file', () => problems().length);
    } finally {
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      for (const made of [uri, checked]) {
        fs.rmSync(made.fsPath, { force: true });
      }
    }
  },
  async 'F-USE-1: Show Unused Code searches, and its filter and switch can be used'() {
    const commands = await vscode.commands.getCommands(true);
    for (const name of [
      'showUnused',
      'unused.filter',
      'unused.clearFilter',
      'unused.showOthers',
      'unused.hideOthers',
    ]) {
      assert.ok(commands.includes(`cal.${name}`), name);
    }
    await vscode.commands.executeCommand('cal.showUnused'); // ends when the list has the focus
    await vscode.commands.executeCommand('cal.unused.showOthers');
    await vscode.commands.executeCommand('cal.unused.clearFilter');
    await vscode.commands.executeCommand('workbench.action.closePanel');
  },
  async 'F-WSP-6: Go to Object opens the object that was typed'() {
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(file('page.txt')));
    await vscode.commands.executeCommand('cal.goToObject', 't50002');
    await until('the object in the editor', async () => {
      await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
      const { activeTextEditor: editor } = vscode.window;
      return (
        editor?.document.uri.path.endsWith('/names.cal') &&
        editor.document.lineAt(editor.selection.active.line).text.trim() === 'OBJECT Table 50002 Harbour'
      );
    });
  },
  async 'F-WSP-13: the report holds no source code'() {
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(file('cp850.cal')));
    await vscode.commands.executeCommand('cal.reportProblem');
    const text = vscode.window.activeTextEditor.document.getText();
    const report = JSON.parse(text);
    assert.equal(report.server, 'running');
    assert.equal(report.platform, `${process.platform} ${process.arch}`);
    assert.equal(report.file.encoding, 'cp850');
    assert.ok(report.state.open.length > 0);
    assert.ok(!text.includes('Größe') && !text.includes('Case') && !text.includes('cp850.cal'));
  },
};

/** On Windows, what VS Code prints does not always arrive. */
const report = (line) => fs.appendFileSync(process.env.CAL_TEST_REPORT, `${line}\n`);

exports.run = async () => {
  let failed = 0;
  for (const [name, test] of Object.entries(tests)) {
    try {
      await test();
      report(`ok   ${name}`);
    } catch (error) {
      failed++;
      report(
        `FAIL ${name}\n${String(error.stack)
          .split('\n')
          .slice(0, 8)
          .map((line) => `   | ${line}`)
          .join('\n')}`,
      );
    }
  }
  if (failed) {
    throw new Error(`${failed} failed`);
  }
};
