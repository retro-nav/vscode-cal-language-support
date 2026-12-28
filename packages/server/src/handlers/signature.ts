import { type Signature, signatureAt } from '@cal/core';
import type { ParameterInformation, SignatureHelp } from 'vscode-languageserver/node';
import { titleOf } from '../search/find.ts';
import { MAX_WAIT_MS, type Session, type TextPlace } from '../session/session.ts';

/** The parameters of the call that is being written (F-SIG-1, F-SIG-2). */
export function registerSignature(session: Session) {
  session.connection.onSignatureHelp(async (place, token) => {
    let found = findSignature(session, place);
    if (!found && !(await session.index.ready(0))) {
      await session.index.ready(MAX_WAIT_MS);
      if (token.isCancellationRequested) {
        return null;
      }
      found = findSignature(session, place);
    }
    return found ? toSignatureHelp(found) : null;
  });
}

function findSignature({ documents, index }: Session, { textDocument, position }: TextPlace): Signature | undefined {
  const document = documents.get(textDocument.uri);
  return document && signatureAt(document.doc, document.meanings(index), index, document.offset(position));
}

function toSignatureHelp(call: Signature): SignatureHelp {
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
  return {
    signatures: [{ label, parameters, documentation: describeOwner(call) }],
    activeSignature: 0,
    activeParameter: call.active,
  };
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
