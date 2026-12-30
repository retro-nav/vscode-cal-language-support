import * as vscode from 'vscode';
import type { LanguageClient } from 'vscode-languageclient/node';
import { type Branch, type UnusedThing, readFilter } from './unused-filter.ts';
import { type UnusedBranch, type UnusedObject, treeOf } from './unused-tree.ts';

type UnusedAnswer =
  | { outcome: 'found'; files: string[]; things: UnusedThing[] }
  | { outcome: 'stopped' }
  | { outcome: 'notAble'; reason: string };
type Node = UnusedBranch | UnusedObject | UnusedThing;

const VIEW = 'cal.unused';
const HAS_LIST = 'cal.hasUnusedList';
const IS_FILTERED = 'cal.isUnusedFiltered';
const SHOWS_OTHERS = 'cal.showsUnusedOfOthers';
const PROMPT =
  'Numbers 50000..99999|37 or <>0, names *post* or "*sales post*", and table, codeunit, …, object, field, function, unnamed, named, kept. All parts have to fit.';

const BRANCHES: Record<Branch, { label: string; icon: string; isOpen: boolean }> = {
  unnamed: { label: 'Not used in this project', icon: 'circle-slash', isOpen: true },
  named: { label: 'Declared as a variable or named in permissions, but never run', icon: 'question', isOpen: true },
  kept: { label: 'Not named, but kept for a reason', icon: 'shield', isOpen: false },
};
const ICONS: Record<UnusedThing['kind'], string> = {
  object: 'package',
  field: 'symbol-field',
  function: 'symbol-method',
};
/** RES-031, DCL-027, DCL-032, SEM-054 */
const REASONS: Record<NonNullable<UnusedThing['kept']>, string> = {
  platform: 'the platform runs it',
  publisher: 'publishes an event, and extensions may subscribe',
  external: 'extensions may call it: [External]',
  notification: 'a notification may run it',
  copied: 'TRANSFERFIELDS copies its table',
  number: 'its number stands in the code',
  text: 'its name stands in a text',
};

/** The list of what nothing uses (F-USE-1, F-USE-2). It is as old as the search that made it, and says when that was. */
export class UnusedView implements vscode.TreeDataProvider<Node>, vscode.Disposable {
  private readonly client: LanguageClient;
  private readonly changed = new vscode.EventEmitter<undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  private readonly view: vscode.TreeView<Node>;
  private readonly commands: vscode.Disposable[];
  private things: UnusedThing[] = [];
  private files: string[] = [];
  private searchedAt = '';
  private filter = '';
  private showsOthers = false;
  private tree: UnusedBranch[] = [];

  constructor(client: LanguageClient) {
    this.client = client;
    this.view = vscode.window.createTreeView(VIEW, { treeDataProvider: this, showCollapseAll: true });
    this.commands = [
      vscode.commands.registerCommand('cal.showUnused', () => this.show()),
      vscode.commands.registerCommand('cal.unused.filter', () => this.askForFilter()),
      vscode.commands.registerCommand('cal.unused.clearFilter', () => this.setFilter('')),
      vscode.commands.registerCommand('cal.unused.showOthers', () => this.setShowsOthers(true)),
      vscode.commands.registerCommand('cal.unused.hideOthers', () => this.setShowsOthers(false)),
    ];
  }

  dispose() {
    vscode.Disposable.from(this.view, this.changed, ...this.commands).dispose();
  }

  getChildren(node?: Node): Node[] {
    if (!node) {
      return this.tree;
    }
    if ('objects' in node) {
      return node.objects;
    }
    return 'parts' in node ? node.parts : [];
  }

  getTreeItem(node: Node): vscode.TreeItem {
    if ('objects' in node) {
      return branchItem(node, this.filter !== '');
    }
    return 'parts' in node ? this.objectItem(node) : this.partItem(node);
  }

  private async show() {
    const answer = await this.client.sendRequest<UnusedAnswer>('cal/unused/find');
    if (answer.outcome === 'stopped') {
      void vscode.window.showInformationMessage('C/AL: The search for unused code was stopped.');
      return;
    }
    if (answer.outcome === 'notAble') {
      void vscode.window.showWarningMessage(`C/AL: Nothing can be called unused. ${answer.reason}`);
      return;
    }
    this.things = answer.things;
    this.files = answer.files;
    this.searchedAt = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    await vscode.commands.executeCommand('setContext', HAS_LIST, true);
    this.refresh();
    await vscode.commands.executeCommand(`${VIEW}.focus`);
  }

  private async askForFilter() {
    const written = await vscode.window.showInputBox({
      title: 'Filter Unused Code',
      value: this.filter,
      prompt: PROMPT,
      validateInput: (text) => {
        const filter = readFilter(text);
        return typeof filter === 'string' ? filter : undefined;
      },
    });
    if (written !== undefined) {
      this.setFilter(written.trim());
    }
  }

  private setFilter(filter: string) {
    this.filter = filter;
    this.refresh();
  }

  private setShowsOthers(showsOthers: boolean) {
    this.showsOthers = showsOthers;
    this.refresh();
  }

  private refresh() {
    const filter = readFilter(this.filter);
    this.tree = treeOf(
      this.things,
      (thing) => (this.showsOthers || thing.isOurs) && (typeof filter === 'string' || filter(thing)),
    );
    this.view.message = this.wordsAbove();
    void vscode.commands.executeCommand('setContext', IS_FILTERED, this.filter !== '');
    void vscode.commands.executeCommand('setContext', SHOWS_OTHERS, this.showsOthers);
    this.changed.fire(undefined);
  }

  /** Nobody may take the list for an order to delete (RES-032, F-USE-3). */
  private wordsAbove(): string {
    const others = this.showsOthers ? 0 : this.things.filter(({ isOurs }) => !isOurs).length;
    return [
      this.filter && `Filter: ${this.filter}.`,
      !this.tree.length && 'Nothing to show.',
      others && `${others} in objects of others are hidden.`,
      `Searched at ${this.searchedAt} in the saved files.`,
      'Web services, job queues, layouts in the database and extensions are not seen: review before you delete.',
    ]
      .filter(Boolean)
      .join(' ');
  }

  private objectItem({ object, self, parts }: UnusedObject): vscode.TreeItem {
    const { Collapsed, None } = vscode.TreeItemCollapsibleState;
    const item = new vscode.TreeItem(`${object.type} ${object.id} ${object.name}`, parts.length ? Collapsed : None);
    item.description = self ? (reasonOf(self) ?? 'the whole object') : `${parts.length}`;
    item.iconPath = new vscode.ThemeIcon(ICONS.object);
    item.command = self && this.openCommand(self);
    return item;
  }

  private partItem(thing: UnusedThing): vscode.TreeItem {
    const { kind, id, name } = thing;
    const item = new vscode.TreeItem(kind === 'field' ? `${id} ${name}` : name);
    item.description = reasonOf(thing) ?? kind;
    item.iconPath = new vscode.ThemeIcon(ICONS[kind]);
    item.command = this.openCommand(thing);
    return item;
  }

  private openCommand({ file, line, character, length }: UnusedThing): vscode.Command {
    const selection = new vscode.Range(line, character, line, character + length);
    return {
      title: 'Open',
      command: 'vscode.open',
      arguments: [vscode.Uri.parse(this.files[file]), { selection, preview: true }],
    };
  }
}

function branchItem({ branch, count }: UnusedBranch, isFiltered: boolean): vscode.TreeItem {
  const { label, icon, isOpen } = BRANCHES[branch];
  const { Expanded, Collapsed } = vscode.TreeItemCollapsibleState;
  const item = new vscode.TreeItem(label, isOpen || isFiltered ? Expanded : Collapsed);
  // VS Code remembers by it what was open, and whoever filters wants to see what is left.
  item.id = isFiltered ? `filtered ${branch}` : branch;
  item.description = `${count}`;
  item.iconPath = new vscode.ThemeIcon(icon);
  return item;
}

const reasonOf = ({ kept }: UnusedThing): string | undefined => kept && REASONS[kept];
