import { type Signature, signaturesAt } from '@cal/core';
import type { ParameterInformation, SignatureHelp, SignatureInformation } from 'vscode-languageserver/node';
import { titleOf } from '../search/find.ts';
import type { Session } from '../session/session.ts';
import { MAX_WAIT_MS, type TextPlace } from '../session/workbench.ts';

/** The parameters of the call that is being written (F-SIG-1, F-SIG-2). */
export function registerSignature(session: Session) {
  session.connection.onSignatureHelp(async (place, token) => {
    let found = findSignature(session, place);
    if (!found.length && !(await session.index.ready(0))) {
      await session.index.ready(MAX_WAIT_MS);
      if (token.isCancellationRequested) {
        return null;
      }
      found = findSignature(session, place);
    }
    return found.length ? toSignatureHelp(found) : null;
  });
}

function findSignature({ documents, index }: Session, { textDocument, position }: TextPlace): Signature[] {
  const document = documents.get(textDocument.uri);
  return document ? signaturesAt(document.doc, document.meanings(index), index, document.offset(position)) : [];
}

const toSignatureHelp = (calls: Signature[]): SignatureHelp => ({
  signatures: calls.map(toSignature),
  activeSignature: 0,
  activeParameter: calls[0].active,
});

function toSignature(call: Signature): SignatureInformation {
  let label = `${call.name}(`;
  const parameters: ParameterInformation[] = [];
  for (const { text, note } of call.parameters) {
    if (parameters.length) {
      label += '; ';
    }
    const start = label.length;
    label += text;
    parameters.push({ label: [start, label.length], documentation: note });
  }
  label += call.returns ? `) : ${call.returns}` : ')';
  return { label, parameters, documentation: describeOwner(call) };
}

function describeOwner({ of: { meaning } }: Signature): string | undefined {
  switch (meaning.is) {
    case 'function':
      return `Function of ${titleOf(meaning.object)}`;
    case 'platform function':
      return meaning.function.description;
    default:
      return undefined;
  }
}
