import type { LanguageText } from '../../../declarations/constant.ts';
import { NOTE } from '../../../declarations/text-constants.ts';
import type { Placed } from '../../../document/document.ts';
import type { Variable } from '../../../meaning/binding/binding.ts';
import type { ExpressionTypes } from '../../../meaning/typing/expression-types.ts';
import { SyntaxKind } from '../../../syntax/kinds.ts';

export interface KnownTexts {
  textsOf(variable: Variable): LanguageText[];
}

/** In every language, without the note; undefined when nobody knows the text before the program runs. */
export function shownTexts(place: Placed, types: ExpressionTypes, known: KnownTexts): string[] | undefined {
  if (place.node.kind === SyntaxKind.String) {
    return [types.textOf(place)];
  }
  const meaning = types.certain(place)?.meaning;
  return meaning?.is === 'variable'
    ? known.textsOf(meaning.variable).flatMap(({ language, text }) => (language === NOTE ? [] : [text]))
    : undefined;
}
