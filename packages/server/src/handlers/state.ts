import { answerExtension } from '../messages.ts';
import type { Session } from '../session/session.ts';

/** For the problem report (F-WSP-13): numbers only, no names and no source text. */
export function registerState(session: Session) {
  answerExtension(session.connection, 'cal/state', () => ({
    index: session.index.status,
    ruleFile: session.ruleFiles.state,
    open: [...session.documents.values()].map(({ doc, lines }) => ({
      characters: doc.text.length,
      lines: lines.count,
      problems: doc.problems().length,
      notUnderstood: doc.gaps(),
      lastRead: doc.lastParse,
    })),
  }));
}
