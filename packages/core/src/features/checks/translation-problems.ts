import { textConstant } from '../../declarations/constant.ts';
import { placeholdersIn } from '../../declarations/placeholders.ts';
import { NOTE, shownText } from '../../declarations/text-constants.ts';
import { type CalDocument, type Placed, childrenOf } from '../../document/document.ts';
import { childrenOfKind, eachOfKind, endOf, firstOfKind, propertyParts } from '../../document/place-queries.ts';
import { optionMembers } from '../../platform/types.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import type { CodeProblem } from './code-problem.ts';

/** SEM-057, SEM-058 */
export type TranslationProblemCode = 'placeholders-differ' | 'option-captions-differ';

type TranslationProblem = CodeProblem<TranslationProblemCode>;

/** A language whose text has other placeholders than the text of the developers. */
export interface PlaceholderDifference {
  language: string;
  missing: string[];
  surplus: string[];
}

/** Which languages of a text constant have other placeholders than `ENU`, or than the first (DCL-015). */
export function placeholderDifferences(doc: CalDocument, constant: Placed): PlaceholderDifference[] {
  const texts = textConstant(doc, constant).filter(({ language, text }) => language !== NOTE && text.trim());
  const original = shownText(texts);
  const wanted = placeholdersIn(original?.text ?? '');
  return texts
    .filter((text) => text !== original)
    .map(({ language, text }) => {
      const found = placeholdersIn(text);
      return {
        language,
        missing: [...wanted].filter((placeholder) => !found.has(placeholder)),
        surplus: [...found].filter((placeholder) => !wanted.has(placeholder)),
      };
    })
    .filter(({ missing, surplus }) => missing.length || surplus.length);
}

/** SEM-057, at the code of each language that differs. */
export function placeholderProblems(doc: CalDocument, constant: Placed): TranslationProblem[] {
  return placeholderDifferences(doc, constant).map((difference) => ({
    code: 'placeholders-differ',
    ...placeOfLanguage(doc, constant, difference.language),
    details: [difference.language, differenceInWords(difference)],
  }));
}

function placeOfLanguage(doc: CalDocument, constant: Placed, language: string) {
  const found = new RegExp(`(?<=['";]\\s*)${language}(?==)`).exec(doc.slice(constant));
  return found
    ? { start: constant.start + found.index, end: constant.start + found.index + language.length }
    : { start: constant.start, end: endOf(constant) };
}

/** `lacks %1 and adds %3` */
export function differenceInWords({ missing, surplus }: PlaceholderDifference): string {
  const parts = [
    ...(missing.length ? [`lacks ${missing.join(', ')}`] : []),
    ...(surplus.length ? [`adds ${surplus.join(', ')}`] : []),
  ];
  return parts.join(' and ');
}

// ---- options

const HOLDS_ENTRIES = new Set<number>([SyntaxKind.ObjectDecl, SyntaxKind.Section, SyntaxKind.Entry]);
/** Microsoft writes `ENU={Locked}` where nobody should translate; that is no caption (DCL-016). */
const ONLY_A_NOTE = /^"?\{Locked/i;

/** SEM-058, for every field and control that has its own options. */
export function* optionCaptionProblems(doc: CalDocument, place: Placed): Generator<TranslationProblem> {
  if (place.node.kind === SyntaxKind.Entry) {
    yield* captionsOfEntry(doc, place);
  }
  for (const child of childrenOf(place)) {
    if (HOLDS_ENTRIES.has(child.node.kind)) {
      yield* optionCaptionProblems(doc, child);
    }
  }
}

function* captionsOfEntry(doc: CalDocument, entry: Placed): Generator<TranslationProblem> {
  const properties = childrenOfKind(entry, SyntaxKind.Property)
    .filter(({ node }) => !node.hasProblem)
    .map(propertyParts);
  const contentOf = (wanted: string) => properties.find(({ name }) => doc.slice(name) === wanted)?.content;
  const options = contentOf('OptionString');
  const captions = contentOf('OptionCaptionML');
  if (!options || captions?.node.kind !== SyntaxKind.LanguageList) {
    return;
  }
  const members = optionMembers(doc.slice(options)).length;
  for (const caption of eachOfKind(captions, SyntaxKind.LanguageText)) {
    const text = firstOfKind(caption, SyntaxKind.Text);
    const code = firstOfKind(caption, SyntaxKind.LangCode);
    if (!text || ONLY_A_NOTE.test(doc.slice(text)) || (code && doc.slice(code) === NOTE)) {
      continue;
    }
    const count = doc.slice(text).split(',').length;
    if (count !== members) {
      const details = [code ? `The ${doc.slice(code)} text` : 'This text', `${count}`, `${members}`];
      yield { code: 'option-captions-differ', start: text.start, end: endOf(text), details };
    }
  }
}
