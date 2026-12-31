import { labelAt } from '@cal/core';
import type { Hover } from 'vscode-languageserver/node';
import { describeName } from '../hover/describe-name.ts';
import { labelHover } from '../hover/hover.ts';
import { markdown } from '../hover/markdown.ts';
import type { Session } from '../session/session.ts';
import type { TextPlace } from '../session/workbench.ts';

export function registerHover(session: Session) {
  session.connection.onHover(async (place, token) => {
    const found = await session.nameAt(place, token);
    if (!found) {
      return hoverOfLabel(session, place);
    }
    const { document, name, isComplete } = found;
    const text = describeName(session, name, {
      document,
      offset: name.start,
      isComplete: isComplete || !session.localFolders().length,
    });
    return text ? { contents: markdown(text), range: document.range(name.start, name.end) } : null;
  });
}

/** Names of properties, triggers and attributes. */
function hoverOfLabel({ documents }: Session, { textDocument, position }: TextPlace): Hover | null {
  const document = documents.get(textDocument.uri);
  const label = document && labelAt(document.doc, document.offset(position));
  return label ? { contents: markdown(labelHover(label)), range: document.range(label.start, label.end) } : null;
}
