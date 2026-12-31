import type { ProjectSetting, SettingInput } from '@cal/core';
import type { EditsAnswer } from '@cal/server/protocol';
import * as vscode from 'vscode';
import type { LanguageClient } from 'vscode-languageclient/node';
import { rangeOf } from './places.ts';
import { ask } from './server.ts';

/** Of the editor and of the rule file. */
const SHARED_SETTINGS = ['cal.encoding', 'cal.numberRanges', 'cal.completeWorkspace', 'cal.tests'];
const OPEN = 'Open the File';
const CREATE = 'Create cal-rules.yaml';
const WHY =
  'The file stands in the root of the project and holds its settings for everybody, and for cal-check on the build server. As soon as it exists, all code rules are on; each can be switched off. For old code, "C/AL: Check the Whole Project" can accept what is found today, so that only new findings are shown.';

interface SettingItem extends vscode.QuickPickItem {
  setting?: ProjectSetting;
}
const OWN_SETTINGS: SettingItem = {
  label: 'Your own settings…',
  description: 'hints, counts and problems in the editor',
  detail: 'What only you see. They stand in the settings of VS Code, not in this file',
};
interface List<Item extends vscode.QuickPickItem> {
  title: string;
  placeholder: string;
  items: Item[];
  /** Where the cursor stands at first. */
  active?: Item;
}
const OPEN_FILE: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon('go-to-file'), tooltip: 'Open the file' };

/** Shows and changes `cal-rules.yaml` from lists (F-RUL-10). The light bulb gives the name of a rule, and only that one is shown; the button above a rule file gives that file. */
export async function projectSettings(client: LanguageClient, given?: unknown) {
  const uri = given instanceof vscode.Uri ? given : await ruleFile(client);
  if (!uri) {
    return;
  }
  const editor = new SettingsEditor(client, uri);
  await (typeof given === 'string' ? editor.changeRule(given) : editor.run());
}

/**
 * What is changed on the settings page goes into the rule file too, if there is one: it comes first, and `cal-check` reads only that.
 * A change of the user's settings reaches every window, so only the one in front writes: the others show other projects.
 */
export async function copyToRuleFile(client: LanguageClient, change: vscode.ConfigurationChangeEvent) {
  if (!SHARED_SETTINGS.some((name) => change.affectsConfiguration(name)) || !vscode.window.state.focused) {
    return;
  }
  const uri = await ask(client, 'cal/ruleFile/find');
  if (uri) {
    await new SettingsEditor(client, vscode.Uri.parse(uri)).copy(change);
  } else if (vscode.workspace.workspaceFolders && !isFileOffered) {
    isFileOffered = true;
    await offerFile(client);
  }
}

/** Asked once in a window: who says no has not forgotten it at the next change. */
let isFileOffered = false;

async function offerFile(client: LanguageClient) {
  const answer = await vscode.window.showInformationMessage(
    'This setting counts only for you. cal-rules.yaml can hold it for the whole project and for cal-check. Creating that file also switches the code rules on.',
    CREATE,
  );
  const uri = answer && (await createFile(client));
  if (uri) {
    await new SettingsEditor(client, uri).showFile();
  }
}

/** Everything that is set in VS Code and that the file can hold, at once. A new file gets it when it is created. */
export async function writeSettings(client: LanguageClient) {
  const isThere = await ask(client, 'cal/ruleFile/find');
  const uri = await ruleFile(client);
  if (!uri) {
    return;
  }
  const editor = new SettingsEditor(client, uri);
  const written = isThere ? await editor.copyAll() : ['your settings'];
  if (!written) {
    return;
  }
  await editor.showFile();
  void vscode.window.showInformationMessage(
    written.length
      ? `Written into cal-rules.yaml: ${written.join('; ')}`
      : 'cal-rules.yaml already holds all that you have set.',
  );
}

async function ruleFile(client: LanguageClient): Promise<vscode.Uri | undefined> {
  const existing = await ask(client, 'cal/ruleFile/find');
  if (existing) {
    return vscode.Uri.parse(existing);
  }
  if (!vscode.workspace.workspaceFolders) {
    void vscode.window.showWarningMessage('Settings belong to a project: open its folder first.');
    return undefined;
  }
  const answer = await vscode.window.showInformationMessage(
    'This project has no settings file yet.',
    { modal: true, detail: WHY },
    CREATE,
  );
  return answer && createFile(client);
}

/** With what is set in VS Code now. */
async function createFile(client: LanguageClient): Promise<vscode.Uri | undefined> {
  const created = await ask(client, 'cal/ruleFile/create');
  if (created?.isNew) {
    return vscode.Uri.parse(created.uri);
  }
  void vscode.window.showWarningMessage(
    created
      ? `${vscode.workspace.asRelativePath(vscode.Uri.parse(created.uri))} is there, but does not count: its name has to be cal-rules.yaml, in small letters.`
      : 'The file can only be created in a folder on this computer.',
  );
  return undefined;
}

class SettingsEditor {
  private readonly client: LanguageClient;
  private readonly uri: vscode.Uri;

  constructor(client: LanguageClient, uri: vscode.Uri) {
    this.client = client;
    this.uri = uri;
  }

  /** Asked for each time, because VS Code closes a document that nobody looks at. */
  private document = () => vscode.workspace.openTextDocument(this.uri);

  /** Comes back to the list after each change, until it is closed. */
  async run() {
    let last: ProjectSetting | undefined;
    for (;;) {
      const settings = await this.read();
      const chosen = settings && (await this.choose(settings, last));
      if (!chosen) {
        return;
      }
      await this.change(chosen);
      last = chosen;
    }
  }

  async changeRule(code: string) {
    const setting = (await this.read())?.find(({ path }) => path[0] === 'rules' && path[1] === code);
    if (setting) {
      await this.change(setting);
    }
  }

  async copy(change: vscode.ConfigurationChangeEvent) {
    const written = await this.copyWhere((name) => change.affectsConfiguration(name, this.uri));
    if (written?.length) {
      void vscode.window
        .showInformationMessage(
          `Also written into cal-rules.yaml, for everybody in the project: ${written.join('; ')}`,
          OPEN,
        )
        .then((chosen) => chosen && this.showFile());
    }
  }

  /** What was written, or nothing when the file has a mistake. What nobody has set stays as the file has it. */
  copyAll(): Promise<string[] | undefined> {
    return this.copyWhere((name) => {
      const set = vscode.workspace.getConfiguration(undefined, this.uri).inspect(name);
      return (set?.workspaceFolderValue ?? set?.workspaceValue ?? set?.globalValue) !== undefined;
    });
  }

  private async copyWhere(isMeant: (name: string) => boolean): Promise<string[] | undefined> {
    const settings = await this.read();
    const written: string[] = [];
    for (const setting of settings?.filter(({ path }) => isMeant(['cal', ...path].join('.'))) ?? []) {
      const value = writtenAs(vscode.workspace.getConfiguration('cal', this.uri).get(setting.path.join('.')));
      if (await this.write(setting, value)) {
        written.push(`${setting.title}: ${value || 'not set'}`);
      }
    }
    return settings && written;
  }

  private async read(): Promise<ProjectSetting[] | undefined> {
    const text = (await this.document()).getText();
    const answer = await ask(this.client, 'cal/ruleFile/settings', { text });
    if ('settings' in answer) {
      return answer.settings;
    }
    await this.showFile(rangeOf(answer.range));
    void vscode.window.showWarningMessage(`Repair this mistake in the file first: ${answer.mistake}`);
    return undefined;
  }

  async showFile(selection?: vscode.Range) {
    await vscode.window.showTextDocument(await this.document(), { selection, preview: false });
  }

  private async choose(settings: ProjectSetting[], last?: ProjectSetting): Promise<ProjectSetting | undefined> {
    const items = settings.flatMap((setting, i): SettingItem[] => {
      const { group } = setting;
      const isFirst = group !== settings[i - 1]?.group;
      return [...(isFirst ? [separator(group)] : []), itemOf(setting)];
    });
    items.push(separator('Only for you'), OWN_SETTINGS);
    const active = items.find(({ setting }) => setting && last && setting.path.join() === last.path.join());
    const title = `C/AL Project Settings: ${vscode.workspace.asRelativePath(this.uri)}`;
    const chosen = await pickOne(
      { title, placeholder: 'Search: encoding, commit, ms:design, off', items, active },
      () => this.showFile(),
    );
    if (chosen === OWN_SETTINGS) {
      await vscode.commands.executeCommand('workbench.action.openSettings', '@ext:retro-nav.cal-language');
    }
    return chosen?.setting;
  }

  private async change(setting: ProjectSetting): Promise<void> {
    const { input } = setting;
    if (input.is === 'one of') {
      return this.changeChoice(setting, input);
    }
    const value = await (input.is === 'some of' ? askSome(setting, input) : this.ask(setting, input));
    if (value !== undefined) {
      await this.write(setting, value);
    }
  }

  private async changeChoice(setting: ProjectSetting, { choices }: Extract<SettingInput, { is: 'one of' }>) {
    const { title, about, written, more = [] } = setting;
    const values = choices.map(({ value, about: detail }) => ({
      label: value,
      description: [value === written && '$(check) now', detail].filter(Boolean).join('  '),
      value,
    }));
    const items: (SettingItem & { value?: string })[] = [
      ...values,
      ...(more.length ? [separator('more')] : []),
      ...more.map(itemOf),
    ];
    const active = values.find(({ value }) => value === written);
    const chosen = await pickOne({ title, placeholder: about, items, active });
    if (chosen?.setting) {
      await this.change(chosen.setting);
    } else if (chosen?.value !== undefined) {
      await this.write(setting, chosen.value);
    }
  }

  private async ask(
    setting: ProjectSetting,
    { is, example }: Extract<SettingInput, { example: string }>,
  ): Promise<string | undefined> {
    const { title, about, written } = setting;
    if (is === 'folders') {
      const folder = { label: '$(folder) Choose a folder…' };
      const pattern = { label: '$(edit) Write folders or patterns…', description: written };
      const chosen = await pickOne({ title, placeholder: about, items: [folder, pattern] });
      if (chosen !== pattern) {
        return chosen && this.askFolder(written);
      }
    }
    return vscode.window.showInputBox({
      title,
      prompt: `${about}. ${is === 'number' ? 'Empty: the usual one.' : 'Commas between several. Empty: not set.'}`,
      placeHolder: `Such as ${example}`,
      value: written,
      validateInput: async (value) => {
        const answer = await this.changeFor(setting, value);
        return 'mistake' in answer ? answer.mistake : undefined;
      },
    });
  }

  /** Beside those that are there already. The folder of the project itself means every folder. */
  private async askFolder(written: string): Promise<string | undefined> {
    const root = vscode.Uri.joinPath(this.uri, '..');
    const [chosen] =
      (await vscode.window.showOpenDialog({
        title: 'Folder with C/AL files',
        openLabel: 'Add This Folder',
        canSelectFiles: false,
        canSelectFolders: true,
        defaultUri: root,
      })) ?? [];
    if (!chosen || chosen.path === root.path) {
      return chosen && '';
    }
    if (!chosen.path.startsWith(`${root.path}/`)) {
      void vscode.window.showWarningMessage('Choose a folder inside the project.');
      return undefined;
    }
    const folder = chosen.path.slice(root.path.length + 1);
    return [written, folder.includes(',') ? `"${folder}"` : folder].filter(Boolean).join(', ');
  }

  private async changeFor({ path }: ProjectSetting, value: string): Promise<EditsAnswer> {
    const text = (await this.document()).getText();
    return ask(this.client, 'cal/ruleFile/change', { text, path, value });
  }

  /** Through the document, so that it can be undone, and saved, because only the saved file counts. Says whether the file has changed. */
  private async write(setting: ProjectSetting, value: string): Promise<boolean> {
    const answer = await this.changeFor(setting, value);
    if ('mistake' in answer) {
      void vscode.window.showErrorMessage(answer.mistake, OPEN).then((chosen) => chosen && this.showFile());
      return false;
    }
    if (!answer.edits.length) {
      return false; // VS Code calls an edit without changes, and saving after it, a failure
    }
    const edit = new vscode.WorkspaceEdit();
    for (const { range, newText } of answer.edits) {
      edit.replace(this.uri, rangeOf(range), newText);
    }
    const isSaved = (await vscode.workspace.applyEdit(edit)) && (await (await this.document()).save());
    if (!isSaved) {
      void vscode.window.showErrorMessage(`${this.uri.fsPath} could not be saved.`);
    }
    return isSaved;
  }
}

/** A value of VS Code's settings in the form that the rule file's change takes. */
function writtenAs(value: unknown): string {
  if (typeof value === 'boolean') {
    return value ? 'yes' : 'no';
  }
  return Array.isArray(value) ? value.join(', ') : String(value ?? '');
}

const separator = (label: string) => ({ label, kind: vscode.QuickPickItemKind.Separator });

const itemOf = (setting: ProjectSetting): SettingItem => ({
  label: setting.title,
  description: setting.shown,
  detail: setting.about,
  setting,
});

async function askSome(
  { title, about, written }: ProjectSetting,
  { choices }: Extract<SettingInput, { is: 'some of' }>,
): Promise<string | undefined> {
  const now = written.split(', ');
  const items = choices.map(({ value }) => ({ label: value, picked: now.includes(value) }));
  const chosen = await vscode.window.showQuickPick(items, { title, placeHolder: about, canPickMany: true });
  return chosen?.map(({ label }) => label).join(', ');
}

/** With `openFile` there is a button for it. */
function pickOne<Item extends vscode.QuickPickItem>(
  { title, placeholder, items, active }: List<Item>,
  openFile?: () => void,
): Promise<Item | undefined> {
  const pick = vscode.window.createQuickPick<Item>();
  Object.assign(pick, { title, placeholder, items, matchOnDescription: true, matchOnDetail: true });
  if (active) {
    pick.activeItems = [active]; // an empty list would mark nothing, and Enter would choose nothing
  }
  pick.buttons = openFile ? [OPEN_FILE] : [];
  return new Promise((resolve) => {
    let chosen: Item | undefined;
    pick.onDidAccept(() => {
      [chosen] = pick.selectedItems;
      pick.hide();
    });
    pick.onDidTriggerButton(() => {
      pick.hide();
      openFile?.();
    });
    pick.onDidHide(() => {
      resolve(chosen);
      pick.dispose();
    });
    pick.show();
  });
}
