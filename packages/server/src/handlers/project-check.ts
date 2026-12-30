import type { BaselineChange, ChangeAnswer, CheckAnswer } from '../session/project-check.ts';
import type { Session } from '../session/session.ts';
import { projectFilesChanged } from './settings.ts';

/** The whole project, when somebody asks for it (F-RUL-8). */
export function registerProjectCheck(session: Session) {
  const { connection, projectCheck } = session;
  connection.onRequest<CheckAnswer, void>('cal/project/check', () => {
    projectFilesChanged(session); // the news about the disk may come later than this
    return projectCheck.check();
  });
  connection.onRequest<ChangeAnswer, void>('cal/baseline/change', ({ change }: { change: BaselineChange }) =>
    changeBaseline(session, change),
  );
}

function changeBaseline(session: Session, change: BaselineChange): ChangeAnswer {
  projectFilesChanged(session);
  const { baselineFile, projectCheck } = session;
  const result = projectCheck.baselineAfter(change);
  if ('outcome' in result) {
    return result;
  }
  const before = baselineFile.accepted.size;
  baselineFile.write(result.baseline);
  projectFilesChanged(session);
  return { outcome: 'changed', before, after: baselineFile.accepted.size };
}
