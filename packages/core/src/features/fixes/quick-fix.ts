import type { CalDocument, Edit } from '../../document/document.ts';
import { endOf } from '../../document/place-queries.ts';
import type { Meanings } from '../../meaning/meanings.ts';
import { ExpressionTypes } from '../../meaning/typing/expression-types.ts';

/** A small change that repairs something, and changes only what it must (F-REF-3, FMT-060). */
export interface QuickFix {
  title: string;
  edits: Edit[];
  /** Nobody would choose another one. */
  isPreferred?: true;
}

/** The types in the piece of code around a place. */
export function typesAround(doc: CalDocument, meanings: Meanings, offset: number): ExpressionTypes | undefined {
  const code = meanings.codeAt(offset);
  return code && new ExpressionTypes(doc.text, meanings.between(code.place.start, endOf(code.place)));
}
