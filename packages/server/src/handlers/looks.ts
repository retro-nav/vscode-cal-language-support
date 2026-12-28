import { COLOURS, type Hint, SHADES, colourOf, hints } from '@cal/core';
import { type InlayHint, type Range, type SemanticTokens, SemanticTokensBuilder } from 'vscode-languageserver/node';
import { declarationLocations } from '../search/find.ts';
import type { Index } from '../workspace/index.ts';
import type { OpenDocument } from '../session/open-document.ts';
import type { Session } from '../session/session.ts';

type Shade = (typeof SHADES)[number];

/** Colours and hints show what is known now, without waiting for the index (Q-PER-5). */
export function registerLooks(session: Session) {
  const { languages } = session.connection;
  languages.semanticTokens.onRange(({ textDocument, range }) => {
    const document = session.documents.get(textDocument.uri);
    return document ? colourNames(session, document, range) : new SemanticTokensBuilder().build();
  });
  languages.inlayHint.on(({ textDocument, range }) => {
    const document = session.documents.get(textDocument.uri);
    if (!document) {
      return [];
    }
    const { index, settings } = session;
    const visible = { start: document.offset(range.start), end: document.offset(range.end) };
    return hints(document.doc, document.meanings(index), visible, settings.hints).map((hint) =>
      toInlayHint(index, document, hint),
    );
  });
}

function colourNames({ index, settings }: Session, document: OpenDocument, range: Range): SemanticTokens {
  const tokens = new SemanticTokensBuilder();
  let previousEnd = { line: -1, character: 0 };
  for (const name of document.meanings(index).between(document.offset(range.start), document.offset(range.end))) {
    const look = colourOf(name, document.doc.text.slice(name.start, name.end), settings.ownNumbers);
    const { start, end } = document.range(name.start, name.end);
    const overlaps =
      start.line < previousEnd.line || (start.line === previousEnd.line && start.character < previousEnd.character);
    // No name goes over the end of a line, and two at one place would break the colours of the whole file.
    if (!look || overlaps || end.line !== start.line) {
      continue;
    }
    tokens.push(start.line, start.character, name.end - name.start, COLOURS.indexOf(look.type), bitsOf(look.shades));
    previousEnd = end;
  }
  return tokens.build();
}

const bitsOf = (shades: readonly Shade[]) => shades.reduce((bits, shade) => bits | (1 << SHADES.indexOf(shade)), 0);

function toInlayHint(index: Index, document: OpenDocument, { at, text, of: explained, before }: Hint): InlayHint {
  const [location] = explained?.meaning.is === 'object' ? declarationLocations(explained.meaning, index, document) : [];
  return {
    position: document.lines.position(at),
    label: location ? [{ value: text, location }] : text,
    ...(before ? { paddingRight: true } : { paddingLeft: true }),
  };
}
