import { type Binding, findObject, labelAt } from '@cal/core';
import { type Hover, type MarkupContent, MarkupKind } from 'vscode-languageserver/node';
import { hoverText, labelHover } from '../hover/hover.ts';
import type { OpenDocument } from '../session/open-document.ts';
import type { Session, TextPlace } from '../session/session.ts';

export const markdown = (value: string): MarkupContent => ({ kind: MarkupKind.Markdown, value });

/** The text about a name, as it is seen from a place in a document. */
export function describeName(
  session: Session,
  name: Binding,
  { document, offset, isComplete }: { document: OpenDocument; offset: number; isComplete: boolean },
): string | undefined {
  const declared = session.objectAt(document, offset);
  return hoverText(name, {
    doc: document.doc,
    complete: isComplete,
    whole: session.settings.isWorkspaceComplete,
    find: (type) => declared && findObject(session.index, declared, type),
  });
}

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
