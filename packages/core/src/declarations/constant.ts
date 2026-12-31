import { literalValue } from '../syntax/text-literal.ts';
import type { CalDocument, Placed } from '../document/document.ts';
import { SyntaxKind } from '../syntax/kinds.ts';
import { eachOfKind } from '../document/place-queries.ts';

/** One text of a constant: `ENU`, `DEU` … or `@@@` for the translator's note (DCL-012). Empty when no language is given (DCL-014). */
export interface LanguageText {
  language: string;
  text: string;
}

const LANGUAGE_PREFIX = /^\s*([A-Z]{3}|@@@)=/;
const NEXT_LANGUAGE = /;\s*(?=(?:[A-Z]{3}|@@@)=)/y;
const QUOTED_TEXT = /^"((?:[^"]|"")*)"/;

/** The texts of a `TextConst` node, as the user sees them: without the quotes of DCL-011 and joined from the pieces of DCL-013. */
export function textConstant(doc: CalDocument, constant: Placed): LanguageText[] {
  const joined = joinedPieces(doc, constant);
  const texts: LanguageText[] = [];
  let position = 0;
  while (position < joined.length) {
    const language = LANGUAGE_PREFIX.exec(joined.slice(position));
    const start = position + (language?.[0].length ?? 0);
    const quoted = QUOTED_TEXT.exec(joined.slice(start));
    const end = endOfText(joined, start + (quoted?.[0].length ?? 0));
    const written = joined.slice(start, end);
    texts.push({
      language: language?.[1] ?? '',
      text: quoted?.[0] === written ? quoted[1].replace(/""/g, '"') : written,
    });
    position = end + 1;
  }
  return texts;
}

function joinedPieces(doc: CalDocument, constant: Placed): string {
  let joined = '';
  for (const string of eachOfKind(constant, SyntaxKind.String)) {
    const piece = literalValue(doc.slice(string));
    if (joined && !/;\s*$/.test(joined) && LANGUAGE_PREFIX.test(piece)) {
      joined += ';';
    }
    joined += piece;
  }
  return joined;
}

/** A semicolon ends a text only at the very end or before another language. */
function endOfText(joined: string, from: number): number {
  for (let i = from; i < joined.length; i++) {
    NEXT_LANGUAGE.lastIndex = i;
    if (joined[i] === ';' && (i + 1 === joined.length || NEXT_LANGUAGE.test(joined))) {
      return i;
    }
  }
  return joined.length;
}
