import type { CalDocument } from '../../document/document.ts';
import type { Workspace } from '../../meaning/binding/binding.ts';
import type { Meanings } from '../../meaning/meanings.ts';
import type { TextRange } from '../../text/text-range.ts';
import { missingVariable } from './missing-variable.ts';
import { operatorParentheses } from './operator-parentheses.ts';
import type { QuickFix } from './quick-fix.ts';
import { similarNames } from './similar-names.ts';
import { subscriberParameters } from './subscriber-parameters.ts';

export type { QuickFix } from './quick-fix.ts';

const isFix = (fix: QuickFix | undefined): fix is QuickFix => fix !== undefined;

/** What repairs a problem that is shown (F-REF-3). */
export function fixesOf(
  doc: CalDocument,
  meanings: Meanings,
  workspace: Workspace,
  { code, start, end }: TextRange & { code: string },
): QuickFix[] {
  switch (code) {
    case 'semicolon-before-else':
      return [{ title: 'Remove the semicolon', edits: [{ start, end: start + 1, text: '' }], isPreferred: true }];
    case 'unknown-name':
      return [
        ...similarNames(doc, meanings, workspace, { start, end }),
        ...[missingVariable(doc, meanings, { start, end })].filter(isFix),
      ];
    default:
      return [];
  }
}

/** What can be repaired at a place where no problem is shown, because it is not proven that C/SIDE rejects it. */
export const fixesAt = (doc: CalDocument, meanings: Meanings, offset: number): QuickFix[] =>
  [operatorParentheses(doc, meanings, offset), subscriberParameters(doc, meanings, offset)].filter(isFix);
