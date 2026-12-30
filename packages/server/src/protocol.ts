// What the server and our extension say to each other beside the language server protocol. The extension takes these types, and nothing else, from here.
import type { ProjectSetting, Severity } from '@cal/core';
import type { UnusedInProject } from '@cal/workspace';
import type { Location, Range, TextEdit } from 'vscode-languageserver/node';

// ---- the check of the project

export interface CheckSummary {
  /** Of this check: who wants to change the baseline by it, says it again. */
  check: number;
  /** Said where a workspace has several, because only one of them is checked. */
  folder?: string;
  files: number;
  /** What the baseline does not accept. */
  isNew: Record<Severity, number>;
  /** Of those, how many `cal.problems.off` hides here. The build server reports them all the same. */
  hidden: number;
  accepted: number;
  /** Accepted, and not found any more. */
  unneeded: number;
  /** Files that could not be checked. */
  failed: number;
  /** Files changed while it ran, so this may not be true any more. */
  isOutdated: boolean;
  hasRules: boolean;
  /** What nothing uses is still searched for, and comes later (specs/006). */
  isSearchingUnused: boolean;
}
export interface NotAble {
  outcome: 'notAble';
  reason: string;
}
export interface Stopped {
  outcome: 'stopped';
}
interface ChangedBaseline {
  outcome: 'changed';
  before: number;
  after: number;
  /** So much code that nothing uses was found only now, and nobody has seen it before. */
  unseen: number;
}
/** What the search for unused code has found after a check, for whoever was told about that. */
export type UnusedNews = { outcome: 'found'; check: number; isNew: number; unneeded: number } | NotAble;
export type CheckAnswer = { outcome: 'checked'; summary: CheckSummary } | Stopped | NotAble;
export type ChangeAnswer = ChangedBaseline | Stopped | NotAble;

// ---- unused code

/** Something that nothing uses, for the list of the editor. */
export interface ListedThing extends Pick<UnusedInProject, 'kind' | 'object' | 'id' | 'name' | 'state' | 'kept'> {
  /** Which of `files` it stands in. */
  file: number;
  line: number;
  character: number;
  length: number;
  /** By the numbers of the project (F-WSP-12). */
  isOurs: boolean;
}
export type UnusedAnswer = { outcome: 'found'; files: string[]; things: ListedThing[] } | Stopped | NotAble;

// ---- the rule file

/** The answer to who wants a rule file. */
export interface CreatedRuleFile {
  uri: string;
  /** False when there was one already; nobody has touched it. */
  isNew: boolean;
}
/** What the text of a rule file says, as a list to change (F-RUL-10). */
export type SettingsAnswer = { settings: ProjectSetting[] } | { mistake: string; range: Range };
export interface SettingChange {
  text: string;
  path: string[];
  value: string;
}
export type EditsAnswer = { edits: TextEdit[] } | { mistake: string };

// ---- lists

/** For *Go to object* (F-WSP-6). */
export interface ObjectsAnswer {
  /** False while the workspace is not read completely. */
  complete: boolean;
  objects: { title: string; location: Location }[];
}
export interface RecordCall {
  place: Location;
  name: string;
  does: string;
  row: string;
  temporary: boolean;
  object: string;
  function?: string;
}
/** Who writes or reads a table (F-NAV-11). */
export interface RecordCallsAnswer {
  table: string;
  calls: RecordCall[];
}
