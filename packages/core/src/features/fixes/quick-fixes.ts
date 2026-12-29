import type { CalDocument } from '../../document/document.ts';
import type { Workspace } from '../../meaning/binding/binding.ts';
import type { Meanings } from '../../meaning/meanings.ts';
import type { TextRange } from '../../text/text-range.ts';
import { missingVariable } from './missing-variable.ts';
import { operatorParentheses } from './operator-parentheses.ts';
import { FixContext, type QuickFix } from './quick-fix.ts';
import { similarNames } from './similar-names.ts';
import { subscriberParameters } from './subscriber-parameters.ts';

export type { QuickFix } from './quick-fix.ts';

const isFix = (fix: QuickFix | undefined): fix is QuickFix => fix !== undefined;

/** What repairs a problem that is shown (F-REF-3). It may be older than the text, so it is looked at again. */
export function fixesOf(
  doc: CalDocument,
  meanings: Meanings,
  workspace: Workspace,
  { code, start, end }: TextRange & { code: string },
): QuickFix[] {
  if (code === 'semicolon-before-else' && doc.text[start] === ';') {
    return [{ title: 'Remove the semicolon', edits: [{ start, end: start + 1, text: '' }], isPreferred: true }];
  }
  if (code === 'unknown-name' && meanings.at(start)?.meaning.is === 'no member') {
    const context = new FixContext(doc, meanings, workspace);
    return [...similarNames(context, { start, end }), ...[missingVariable(context, { start, end })].filter(isFix)];
  }
  return [];
}

/** What can be repaired at a place where no problem is shown, because it is not proven that C/SIDE rejects it, or it only fails at run time. */
export function fixesAt(doc: CalDocument, meanings: Meanings, workspace: Workspace, offset: number): QuickFix[] {
  const context = new FixContext(doc, meanings, workspace);
  return [operatorParentheses(context, offset), subscriberParameters(context, offset)].filter(isFix);
}
