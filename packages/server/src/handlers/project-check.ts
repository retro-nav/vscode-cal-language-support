import type { BaselineChange } from '@cal/workspace';
import type { ChangeAnswer, CheckAnswer } from '../session/project-check.ts';
import type { Session } from '../session/session.ts';
import { projectFilesChanged } from './settings.ts';

interface WantedChange {
  change: BaselineChange;
  /** The number of the check whose result somebody has seen. */
  check: number;
}

/** The whole project, when somebody asks for it (F-RUL-8). */
export function registerProjectCheck(session: Session) {
  const { connection, projectCheck } = session;
  connection.onRequest<CheckAnswer, void>('cal/project/check', () => {
    projectFilesChanged(session); // the news about the disk may come later than this
    return projectCheck.check();
  });
  connection.onRequest<ChangeAnswer, void>('cal/baseline/change', async ({ change, check }: WantedChange) => {
    projectFilesChanged(session);
    const answer = await projectCheck.changeBaseline(change, check);
    projectFilesChanged(session);
    return answer;
  });
}
