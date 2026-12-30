import type { Session } from '../session/session.ts';
import { type WrittenSettings, readSettings } from '../session/settings.ts';
import { publishProblems } from './problems.ts';

/** The settings of the editor and the rule file of the project, together (F-RUL-2). */
export function registerSettings(session: Session) {
  const { connection } = session;
  connection.onDidChangeConfiguration(({ settings }) => changeSettings(session, settings?.cal));
  connection.onRequest('cal/ruleFile/create', () => {
    const created = session.ruleFiles.create(session.written);
    ruleFileChanged(session);
    return created ?? null;
  });
}

/** Before the workspace is read, which depends on the code page. */
export function readFirstSettings(session: Session) {
  session.ruleFiles.read();
  takeSettings(session);
}

export function ruleFileChanged(session: Session) {
  if (session.ruleFiles.read()) {
    applySettings(session);
  }
}

function changeSettings(session: Session, written: WrittenSettings = {}) {
  session.written = written;
  applySettings(session);
}

function takeSettings(session: Session) {
  const { facts, rules } = session.ruleFiles;
  session.settings = readSettings(session.written, facts, rules);
  // The editor itself opens the files, in the code page that the project names.
  void session.connection.sendNotification('cal/encoding', { encoding: facts?.encoding ?? null });
}

function applySettings(session: Session) {
  const previous = session.settings;
  takeSettings(session);
  for (const document of session.documents.values()) {
    publishProblems(session, document);
  }
  session.problemSearch.settingsChanged();
  session.deletedObjects.publishClosedFiles();
  session.refresher.refresh();
  if (session.settings.encoding !== previous.encoding || session.settings.files !== previous.files) {
    session.readWorkspace();
  }
}
