import type { Session } from '../session/session.ts';

/** For the problem report (F-WSP-13): numbers only, no names and no source text. */
export function registerState(session: Session) {
  session.connection.onRequest('cal/state', () => ({
    index: session.index.status,
    hasRuleFile: session.ruleFiles.facts !== undefined,
    open: [...session.documents.values()].map(({ doc, lines }) => ({
      characters: doc.text.length,
      lines: lines.count,
      problems: doc.problems().length,
      notUnderstood: doc.gaps(),
      lastRead: doc.lastParse,
    })),
  }));
}
