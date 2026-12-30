import { type QuickFix, fixesAt, fixesOf, isRuleCode } from '@cal/core';
import {
  type CodeAction,
  CodeActionKind,
  type CodeActionParams,
  type Diagnostic,
  TextDocumentEdit,
} from 'vscode-languageserver/node';
import type { OpenDocument } from '../session/open-document.ts';
import type { Session } from '../session/session.ts';

/** Each is tried out, which takes a while in a large object; somebody may have selected all of it (Q-PER-4). */
const MOST_PROBLEMS = 10;

/** Small repairs at the cursor (F-REF-3). */
export function registerFixes(session: Session) {
  session.connection.onCodeAction((params) => findFixes(session, params));
}

function findFixes({ documents, index }: Session, { textDocument, range, context }: CodeActionParams): CodeAction[] {
  const document = documents.get(textDocument.uri);
  const isWanted = !context.only || context.only.includes(CodeActionKind.QuickFix);
  if (!document || !isWanted) {
    return [];
  }
  const { doc } = document;
  const meanings = document.meanings(index);
  const ofProblems = context.diagnostics.slice(0, MOST_PROBLEMS).flatMap((diagnostic) => {
    const [start, end] = [document.offset(diagnostic.range.start), document.offset(diagnostic.range.end)];
    const code = `${diagnostic.code}`;
    return [
      ...fixesOf(doc, meanings, index, { code, start, end }).map((fix) => toAction(document, fix, diagnostic)),
      ...(isRuleCode(code) ? [toRule(code, diagnostic)] : []),
    ];
  });
  const ofPlace = fixesAt(doc, meanings, index, document.offset(range.start)).map((fix) => toAction(document, fix));
  return [...ofProblems, ...ofPlace];
}

/** Whoever disagrees with a finding gets to the rule from there (F-RUL-10). */
function toRule(code: string, diagnostic: Diagnostic): CodeAction {
  const title = `Change the rule '${code}'…`;
  const command = { title, command: 'cal.projectSettings', arguments: [code] };
  return { title, kind: CodeActionKind.QuickFix, diagnostics: [diagnostic], command };
}

function toAction(
  document: OpenDocument,
  { title, edits, isPreferred }: QuickFix,
  diagnostic?: Diagnostic,
): CodeAction {
  const { uri, version } = document;
  const changes = edits.map(({ start, end, text }) => ({ range: document.range(start, end), newText: text }));
  return {
    title,
    kind: CodeActionKind.QuickFix,
    isPreferred,
    diagnostics: diagnostic && [diagnostic],
    edit: { documentChanges: [TextDocumentEdit.create({ uri, version }, changes)] },
  };
}
