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
