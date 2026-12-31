import { type Binding, findObject } from '@cal/core';
import type { OpenDocument } from '../session/open-document.ts';
import type { Workbench } from '../session/workbench.ts';
import { hoverText } from './hover.ts';

/** The text about a name, as it is seen from a place in a document. */
export function describeName(
  workbench: Workbench,
  name: Binding,
  { document, offset, isComplete }: { document: OpenDocument; offset: number; isComplete: boolean },
): string | undefined {
  const declared = workbench.objectAt(document, offset);
  return hoverText(name, {
    doc: document.doc,
    complete: isComplete,
    whole: workbench.settings.isWorkspaceComplete,
    find: (type) => declared && findObject(workbench.index, declared, type),
  });
}
