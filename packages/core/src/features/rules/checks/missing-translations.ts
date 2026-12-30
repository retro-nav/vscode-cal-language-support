import { type LanguageText, textConstant } from '../../../declarations/constant.ts';
import { NOTE, shownText } from '../../../declarations/text-constants.ts';
import { type CalDocument, type Placed, childrenOf } from '../../../document/document.ts';
import { eachOfKind, endOf, firstOfKind } from '../../../document/place-queries.ts';
import { SyntaxKind } from '../../../syntax/kinds.ts';
import type { TextRange } from '../../../text/text-range.ts';
import type { CodeProblem } from '../../checks/code-problem.ts';
import { placeOfLanguage } from './translation-problems.ts';

type MissingTranslation = CodeProblem<'missing-translation'>;

/** `{Locked="Excel"}` protects only that word, so the text still needs a translation (DCL-016). */
const LOCKED = /\{\s*Locked\s*\}/i;
/** `%1`, or the note in front of a text. */
const NO_WORDS = /%\d+|\{\s*Locked[^}]*\}/gi;

/** DCL-017: each language of the project that a text or caption lacks, section by section and entry by entry. */
export function* missingTranslations(
  doc: CalDocument,
  languages: readonly string[],
): Generator<MissingTranslation[], void, undefined> {
  if (!languages.length) {
    return;
  }
  for (const object of eachOfKind({ node: doc.root, start: 0 }, SyntaxKind.ObjectDecl)) {
    for (const section of childrenOf(object)) {
      for (const part of childrenOf(section)) {
        yield [...textsIn(part)].flatMap((texts) => problemsOf(doc, texts, languages));
      }
    }
  }
}

/** Constants and lists of languages. Statements hold none. */
function* textsIn(place: Placed): Generator<Placed> {
  const { kind, hasProblem } = place.node;
  if (kind === SyntaxKind.TextConst || kind === SyntaxKind.LanguageList) {
    if (!hasProblem) {
      yield place;
    }
  } else if (kind !== SyntaxKind.Block) {
    for (const child of childrenOf(place)) {
      yield* textsIn(child);
    }
  }
}

function problemsOf(doc: CalDocument, place: Placed, languages: readonly string[]): MissingTranslation[] {
  const isConstant = place.node.kind === SyntaxKind.TextConst;
  const texts = isConstant ? textConstant(doc, place) : textsOfList(doc, place);
  const shown = shownText(texts.filter(needsTranslation));
  const hasNoLanguage = texts.some(({ language }) => !language);
  if (!shown || hasNoLanguage || texts.some(({ text }) => LOCKED.test(text))) {
    return [];
  }
  const marked = isConstant ? placeOfLanguage(doc, place, shown.language) : placeInList(doc, place, shown.language);
  return languages
    .filter((wanted) => !texts.some(({ language, text }) => language === wanted && text.trim()))
    .map((language) => ({ code: 'missing-translation', ...marked, details: [language] }));
}

/** `%1 - %2` reads the same in every language. */
const needsTranslation = ({ language, text }: LanguageText) =>
  language !== NOTE && /\p{L}/u.test(text.replace(NO_WORDS, ''));

function textsOfList(doc: CalDocument, list: Placed): LanguageText[] {
  return [...eachOfKind(list, SyntaxKind.LanguageText)].map((entry) => {
    const code = firstOfKind(entry, SyntaxKind.LangCode);
    const text = firstOfKind(entry, SyntaxKind.Text);
    return { language: code ? doc.slice(code) : '', text: text ? doc.slice(text).replace(/^"|"$/g, '') : '' };
  });
}

function placeInList(doc: CalDocument, list: Placed, language: string): TextRange {
  for (const entry of eachOfKind(list, SyntaxKind.LanguageText)) {
    const code = firstOfKind(entry, SyntaxKind.LangCode);
    if (code && doc.slice(code) === language) {
      return { start: code.start, end: endOf(code) };
    }
  }
  return { start: list.start, end: endOf(list) };
}
