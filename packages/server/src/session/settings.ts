import {
  type CheckSettings,
  type HintKinds,
  type NumberRanges,
  type ProjectFacts,
  type RuleFile,
  type WrittenProject,
  checkSettings,
  isRuleCode,
  numberRanges,
} from '@cal/core';
import type { ClientCapabilities } from 'vscode-languageserver/node';

/** The settings `cal.*` as the user wrote them: anything may be missing. */
export interface WrittenSettings extends WrittenProject {
  hints?: Partial<HintKinds>;
  lenses?: { events?: unknown; uses?: unknown };
  problems?: { off?: string[] };
}

export interface Settings extends CheckSettings {
  problemsOff: ReadonlySet<string>;
  /** Undefined: found out for each file. */
  encoding: string | undefined;
  /** The user says that every object is in the workspace (F-WSP-8). */
  isWorkspaceComplete: boolean;
  hints: HintKinds;
  showsEventLenses: boolean;
  showsUseLenses: boolean;
  ownNumbers: NumberRanges;
}

/** What the project says about itself in its rule file counts before the settings of the editor. */
export function readSettings(
  fromEditor: WrittenSettings = {},
  facts?: ProjectFacts,
  rules?: RuleFile['rules'],
): Settings {
  const written = { ...fromEditor, ...facts, tests: { ...fromEditor.tests, ...facts?.tests } };
  return {
    problemsOff: new Set(written.problems?.off ?? []),
    encoding: typeof written.encoding === 'string' && written.encoding !== 'auto' ? written.encoding : undefined,
    isWorkspaceComplete: written.completeWorkspace === true,
    hints: readHints(written.hints),
    showsEventLenses: written.lenses?.events !== false,
    showsUseLenses: written.lenses?.uses !== false,
    ownNumbers: numberRanges(written.numberRanges),
    ...checkSettings(written, rules),
  };
}

/** Which code rules count, the project says alone: the build server knows no settings of an editor (Q-COR-5). */
export const isHiddenProblem = (code: string, { problemsOff }: Pick<Settings, 'problemsOff'>) =>
  !isRuleCode(code) && problemsOff.has(code);

function readHints(written: Partial<HintKinds> = {}): HintKinds {
  const { parameterNames } = written;
  return {
    objectNames: written.objectNames !== false,
    textConstants: written.textConstants !== false,
    parameterNames: parameterNames === 'literals' || parameterNames === 'all' ? parameterNames : 'off',
    optionNumbers: written.optionNumbers === true,
    withRecords: written.withRecords === true,
    temporaryRecords: written.temporaryRecords === true,
  };
}

/** What the editor at the other end can do. */
export interface ClientSupport {
  progress: boolean;
  watchedFiles: boolean;
  workspaceFolders: boolean;
  snippets: boolean;
  refreshColours: boolean;
  refreshHints: boolean;
  refreshLenses: boolean;
  /** Changes can wait for the user's consent. */
  confirmsChanges: boolean;
}

export function readClientSupport({ window, workspace, textDocument }: ClientCapabilities = {}): ClientSupport {
  return {
    progress: window?.workDoneProgress === true,
    watchedFiles: workspace?.didChangeWatchedFiles?.dynamicRegistration === true,
    workspaceFolders: workspace?.workspaceFolders === true,
    snippets: textDocument?.completion?.completionItem?.snippetSupport === true,
    refreshColours: workspace?.semanticTokens?.refreshSupport === true,
    refreshHints: workspace?.inlayHint?.refreshSupport === true,
    refreshLenses: workspace?.codeLens?.refreshSupport === true,
    confirmsChanges: workspace?.workspaceEdit?.changeAnnotationSupport !== undefined,
  };
}
