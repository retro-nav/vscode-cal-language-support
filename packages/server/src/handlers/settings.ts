import { Lines, changeSetting, projectSettings } from '@cal/core';
import type { EditsAnswer, SettingChange, SettingsAnswer } from '../protocol.ts';
import type { Session } from '../session/session.ts';
import { type WrittenSettings, readSettings } from '../session/settings.ts';
import { publishProblems } from './problems.ts';

/** The settings of the editor and the rule file of the project, together (F-RUL-2). */
export function registerSettings(session: Session) {
  const { connection } = session;
  connection.onDidChangeConfiguration(({ settings }) => changeSettings(session, settings?.cal));
  connection.onRequest('cal/ruleFile/create', () => {
    const created = session.ruleFiles.create(session.written);
    projectFilesChanged(session);
    return created ?? null;
  });
  connection.onRequest('cal/ruleFile/find', () => {
    projectFilesChanged(session); // the editor may tell about a new file only later
    return session.ruleFiles.counting ?? null;
  });
  connection.onRequest<SettingsAnswer, void>('cal/ruleFile/settings', ({ text }: { text: string }) =>
    listSettings(text, session.written),
  );
  connection.onRequest<EditsAnswer, void>('cal/ruleFile/change', (change: SettingChange) => findChange(change));
}

function listSettings(text: string, written: WrittenSettings): SettingsAnswer {
  const listed = projectSettings(text, written);
  if ('settings' in listed) {
    return listed;
  }
  const [{ message, start, end }] = listed.mistakes;
  return { mistake: message, range: rangeIn(new Lines(text), start, end) };
}

const rangeIn = (lines: Lines, start: number, end: number) => ({
  start: lines.position(start),
  end: lines.position(end),
});

/** The client makes the change, so that it can be undone there. */
function findChange({ text, path, value }: SettingChange): EditsAnswer {
  const change = changeSetting(text, path, value);
  if ('mistake' in change) {
    return change;
  }
  const lines = new Lines(text);
  return {
    edits: change.edits.map(({ start, end, text: newText }) => ({ range: rangeIn(lines, start, end), newText })),
  };
}

/** Before the workspace is read, which depends on the code page. */
export function readFirstSettings(session: Session) {
  session.ruleFiles.read();
  session.baselineFile.read();
  takeSettings(session);
}

export function projectFilesChanged(session: Session) {
  const haveRulesChanged = session.ruleFiles.read();
  // Which baseline counts depends on the rule file.
  const hasBaselineChanged = session.baselineFile.read();
  if (haveRulesChanged || hasBaselineChanged) {
    applySettings(session);
  }
  if (haveRulesChanged) {
    session.projectCheck.forget();
  } else if (hasBaselineChanged) {
    session.projectCheck.compareAgain();
  }
}

function changeSettings(session: Session, written: WrittenSettings = {}) {
  session.written = written;
  applySettings(session);
  session.projectCheck.showAgain();
}

function takeSettings(session: Session) {
  const { facts, rules } = session.ruleFiles;
  session.settings = readSettings(session.written, facts, rules);
  // The editor itself opens the files, in the code page that the project names.
  void session.connection.sendNotification('cal/encoding', { encoding: facts?.encoding ?? null });
}

function applySettings(session: Session) {
  takeSettings(session);
  for (const document of session.documents.values()) {
    publishProblems(session, document);
  }
  session.problemSearch.settingsChanged();
  session.deletedObjects.publishClosedFiles();
  session.refresher.refresh();
  session.readWorkspaceIfChanged();
}
