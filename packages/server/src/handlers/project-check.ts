import { answerExtension } from '../messages.ts';
import type { Session } from '../session/session.ts';

/** The whole project, and the list of what nothing in it uses (F-USE-1), when somebody asks for it (F-RUL-8). */
export function registerProjectCheck(session: Session) {
  const { connection, projectCheck, unusedSearch } = session;
  answerExtension(connection, 'cal/project/check', () => {
    session.projectFilesChanged(); // the news about the disk may come later than this
    return projectCheck.check();
  });
  answerExtension(connection, 'cal/unused/find', () => {
    session.projectFilesChanged();
    return unusedSearch.list();
  });
  answerExtension(connection, 'cal/baseline/change', async ({ change, check }) => {
    session.projectFilesChanged();
    const answer = await projectCheck.changeBaseline(change, check);
    session.projectFilesChanged();
    return answer;
  });
}
