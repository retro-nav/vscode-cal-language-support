import { type CalDocument, type Placed, childrenOf } from './document.ts';
import { K } from './kinds.ts';

/** One text of a constant: `ENU`, `DEU` … or `@@@` for the translator's note (DCL-012). Empty when no language is given (DCL-014). */
export interface LanguageText {
  language: string;
  text: string;
}

const START = /^\s*([A-Z]{3}|@@@)=/;
const NEXT = /;\s*(?=(?:[A-Z]{3}|@@@)=)/y;

/** The texts of a `TextConst` node, as the user sees them: without the quotes of DCL-011 and joined from the pieces of DCL-013. */
export function textConstant(doc: CalDocument, constant: Placed): LanguageText[] {
  let value = '';
  for (const p of childrenOf(constant)) {
    if (p.node.kind !== K.String) {
      continue;
    }
    const piece = doc.slice(p).replace(/^'|'$/g, '').replace(/''/g, "'");
    if (value && !/;\s*$/.test(value) && START.test(piece)) {
      value += ';';
    }
    value += piece;
  }
  const texts: LanguageText[] = [];
  for (let i = 0; i < value.length; ) {
    const start = START.exec(value.slice(i));
    i += start?.[0].length ?? 0;
    const quoted = /^"((?:[^"]|"")*)"/.exec(value.slice(i));
    const from = i;
    if (quoted) {
      i += quoted[0].length;
    }
    for (; i < value.length; i++) {
      NEXT.lastIndex = i;
      if (value[i] === ';' && (i + 1 === value.length || NEXT.test(value))) {
        break;
      }
    }
    const plain = value.slice(from, i);
    texts.push({
      language: start?.[1] ?? '',
      text: quoted && quoted[0] === plain ? quoted[1].replace(/""/g, '"') : plain,
    });
    i++;
  }
  return texts;
}
