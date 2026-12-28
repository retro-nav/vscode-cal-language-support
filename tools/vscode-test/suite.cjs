// Runs inside VS Code against the installed package: what a user sees, through the real protocol.
const vscode = require('vscode');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const folder = () => vscode.workspace.workspaceFolders[0].uri;
const file = (name) => vscode.Uri.joinPath(folder(), name);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, f) {
  const end = Date.now() + 60000;
  for (;;) {
    const v = await f();
    if (v) {
      return v;
    }
    if (Date.now() > end) {
      throw new Error(`never happened: ${what}`);
    }
    await sleep(100);
  }
}
const symbols = (uri) =>
  until('outline', async () => {
    const s = await vscode.commands.executeCommand('vscode.executeDocumentSymbolProvider', uri);
    return s?.length && s;
  });
const names = (list) => list.flatMap((s) => [s.name, ...names(s.children)]);

const tests = {
  'the extension is installed from its package'() {
    assert.ok(vscode.extensions.getExtension('retro-nav.cal-language'));
  },
  async 'F-WSP-3: a .txt with an object header becomes C/AL, a letter does not'() {
    const page = await vscode.workspace.openTextDocument(file('page.txt'));
    await until(
      'language',
      () => vscode.workspace.textDocuments.find((d) => d.uri.path === page.uri.path)?.languageId === 'cal',
    );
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
      for (const extension of ['cal', 'CAL', 'txt', 'TXT', 'nav', 'NAV', 'Nav']) {
        for (const [i, bytes] of [source, Buffer.concat([Buffer.from('\r\n'), source])].entries()) {
          const uri = make(`kind-${extension}-${i}.${extension}`, bytes);
          await vscode.workspace.openTextDocument(uri);
          await until(
            `C/AL for ${uri.path}`,
            () => vscode.workspace.textDocuments.find((d) => d.uri.path === uri.path)?.languageId === 'cal',
          );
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
        const s = await state();
        return s.state === 'ready' && s.files === files && s;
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
  async 'F-DIA-1: one error at the semicolon, gone when it is removed'() {
    const uri = file('else.cal');
    const editor = await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri));
    const [d] = await until('error', () => {
      const l = vscode.languages.getDiagnostics(uri);
      return l.length && l;
    });
    assert.equal(vscode.languages.getDiagnostics(uri).length, 1);
    assert.equal(d.code.value, 'semicolon-before-else');
    assert.equal(editor.document.getText(d.range), ';');
    await editor.edit((e) => e.delete(d.range));
    await until('no error', () => vscode.languages.getDiagnostics(uri).length === 0);
    await vscode.commands.executeCommand('undo');
    await until('error again', () => vscode.languages.getDiagnostics(uri).length === 1);
    await vscode.commands.executeCommand('workbench.action.files.revert');
  },
  async 'F-EDT-1, F-EDT-2: folding and selection'() {
    const uri = file('page.txt');
    const folds = await vscode.commands.executeCommand('vscode.executeFoldingRangeProvider', uri);
    assert.ok(folds.some((f) => f.start === 0) && folds.length > 4);
    const doc = await vscode.workspace.openTextDocument(uri);
    const at = doc.positionAt(doc.getText().indexOf('x := 1'));
    const [s] = await vscode.commands.executeCommand('vscode.executeSelectionRangeProvider', uri, [at]);
    assert.equal(doc.getText(s.range), 'x');
    assert.equal(doc.getText(s.parent.range), 'x := 1');
  },
  async 'A10: a file in code page 850 is shown right, and saving an edit changes only that edit'() {
    const uri = file('cp850.cal');
    const before = fs.readFileSync(uri.fsPath);
    const editor = await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri));
    assert.equal(editor.document.encoding, 'cp850');
    assert.ok(editor.document.getText().includes('Größe Åse'));
    const at = editor.document.getText().indexOf('Code20');
    const pos = editor.document.positionAt(at);
    await editor.edit((e) => e.replace(new vscode.Range(pos, pos.translate(0, 6)), 'Code30'));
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
      const doc = await until('right encoding', () =>
        vscode.workspace.textDocuments.find(
          (d) => d.uri.path === copy.path && d.languageId === 'cal' && d.encoding === 'windows1252',
        ),
      );
      await until('right letters', () => doc.getText().includes('Größe') && !doc.getText().includes('\ufffd')); // the text follows the encoding a moment later
      assert.equal(vscode.workspace.getConfiguration('files').inspect('associations').workspaceValue, undefined);
    } finally {
      await settings.update('encoding', undefined, vscode.ConfigurationTarget.Workspace);
      fs.rmSync(copy.fsPath);
    }
  },
  async 'F-WSP-2: VS Code knows every code page that the setting offers'() {
    const offered = vscode.extensions
      .getExtension('retro-nav.cal-language')
      .packageJSON.contributes.configuration.properties['cal.encoding'].enum.filter((e) => e !== 'auto');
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
      .findIndex((l) => l.includes('w := 1'));
    editor.selection = new vscode.Selection(line, 6, line, 6);
    await vscode.commands.executeCommand('editor.action.commentLine');
    assert.match(editor.document.lineAt(line).text, /^ {6}\/\/ w := 1;/);
    await vscode.commands.executeCommand('workbench.action.files.revert');
  },
  async 'F-WSP-2: the button of the warning opens the file again in the right encoding, and leaves the file alone'() {
    const copy = file('wrong.cal');
    const bytes = Buffer.from(fs.readFileSync(file('page.txt').fsPath, 'latin1').replace('Post', 'Größe'), 'utf8');
    fs.writeFileSync(copy.fsPath, bytes);
    const now = () => vscode.workspace.textDocuments.find((d) => d.uri.path === copy.path);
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
      for (const c of text) {
        await vscode.commands.executeCommand('type', { text: c });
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
    const ask = (what, ...more) => vscode.commands.executeCommand(`vscode.${what}`, uri, ...more);
    const all = new vscode.Range(0, 0, doc.lineCount, 0);
    const on = (row, word) => doc.positionAt(doc.getText().indexOf(row) + row.indexOf(word) + 1);
    const at = on('Owner.SETRANGE(Name', 'Name');
    const [hover] = await until('hover', async () => {
      const h = await ask('executeHoverProvider', at);
      return h.length && h;
    });
    assert.match(hover.contents[0].value, /Field 1 of table 50003 \*\*Owner\*\*/);
    const [to] = await ask('executeDefinitionProvider', at);
    assert.equal(doc.getText(to.range ?? to.targetSelectionRange), 'Name');
    const hints = await ask('executeInlayHintProvider', all);
    assert.ok(
      hints.some(
        (h) =>
          (typeof h.label === 'string' ? h.label : h.label[0].value) === 'Owner' &&
          h.position.line === on('Owner@1', 'Owner').line,
      ),
    );
    const { data } = await ask('provideDocumentRangeSemanticTokens', all);
    assert.ok(data.length > 50);
    assert.equal(vscode.workspace.getConfiguration('editor', doc).get('semanticHighlighting.enabled'), true);
    const marks = await ask('executeDocumentHighlights', on('Owner@1', 'Owner'));
    assert.deepEqual(
      marks.map((m) => doc.getText(m.range)),
      ['Owner', 'Owner'],
    );
    const uses = await ask('executeReferenceProvider', at);
    assert.deepEqual(
      uses.map((u) => doc.getText(u.range)),
      ['Name', 'Name'],
    ); // the declaration and the call
    const list = await ask('executeCompletionItemProvider', at);
    assert.deepEqual(
      list.items.map((i) => i.label.label ?? i.label),
      ['Name'],
    ); // the only field of the table
    const found = await vscode.commands.executeCommand('vscode.executeWorkspaceSymbolProvider', 't50003');
    assert.equal(found[0].name, 'Table 50003 Owner');
  },
  async 'F-WSP-6: Go to Object opens the object that was typed'() {
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(file('page.txt')));
    await vscode.commands.executeCommand('cal.goToObject', 't50002');
    await until('the object in the editor', async () => {
      await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
      const { activeTextEditor: e } = vscode.window;
      return (
        e?.document.uri.path.endsWith('/names.cal') &&
        e.document.lineAt(e.selection.active.line).text.trim() === 'OBJECT Table 50002 Harbour'
      );
    });
  },
  async 'F-WSP-13: the report holds no source code'() {
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(file('cp850.cal')));
    await vscode.commands.executeCommand('cal.reportProblem');
    const text = vscode.window.activeTextEditor.document.getText();
    const report = JSON.parse(text);
    assert.equal(report.server, 'running');
    assert.equal(report.file.encoding, 'cp850');
    assert.ok(report.state.open.length > 0);
    assert.ok(!text.includes('Größe') && !text.includes('Case') && !text.includes('cp850.cal'));
  },
};

exports.run = async () => {
  let failed = 0;
  for (const [name, test] of Object.entries(tests)) {
    try {
      await test();
      console.log(`ok   ${name}`);
    } catch (e) {
      failed++;
      console.log(
        `FAIL ${name}\n${String(e.stack)
          .split('\n')
          .slice(0, 8)
          .map((l) => `   | ${l}`)
          .join('\n')}`,
      );
    }
  }
  if (failed) {
    throw new Error(`${failed} failed`);
  }
};
