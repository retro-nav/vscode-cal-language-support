import { Lines, changeSetting, projectSettings } from '@cal/core';
import { answerExtension } from '../messages.ts';
import type { EditsAnswer, SettingChange, SettingsAnswer } from '../protocol.ts';
import type { Session } from '../session/session.ts';
import type { WrittenSettings } from '../session/settings.ts';

/** The settings of the editor and the rule file of the project, together (F-RUL-2). */
export function registerSettings(session: Session) {
  const { connection } = session;
  connection.onDidChangeConfiguration(({ settings }) => session.changeSettings(settings?.cal));
  answerExtension(connection, 'cal/ruleFile/create', () => {
    const created = session.ruleFiles.create(session.written);
    session.projectFilesChanged();
    return created ?? null;
  });
  answerExtension(connection, 'cal/ruleFile/find', () => {
    session.projectFilesChanged(); // the editor may tell about a new file only later
    return session.ruleFiles.counting ?? null;
  });
  answerExtension(connection, 'cal/ruleFile/settings', ({ text }) => listSettings(text, session.written));
  answerExtension(connection, 'cal/ruleFile/change', (change) => findChange(change));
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
