import { textConstant } from '../../declarations/constant.ts';
import { certainPlaceholdersIn, possiblePlaceholdersIn } from '../../declarations/placeholders.ts';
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
  const originalText = original?.text ?? '';
  return texts
    .filter((text) => text !== original)
    .map(({ language, text }) => ({
      language,
      missing: certainlyOnlyIn(originalText, text),
      surplus: certainlyOnlyIn(text, originalText),
    }))
    .filter(({ missing, surplus }) => missing.length || surplus.length);
}

/** What is in doubt in the other text may be there. */
function certainlyOnlyIn(text: string, other: string): string[] {
  const possible = possiblePlaceholdersIn(other);
  return [...certainPlaceholdersIn(text)].filter((placeholder) => !possible.has(placeholder));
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
const ONLY_A_NOTE = /^"?(?:@@@=)?\{Locked/i;

/** Every field and control, and whether it is a field of a table. */
export function* entriesIn(doc: CalDocument, outer: Placed): Generator<{ entry: Placed; isField: boolean }> {
  const name = outer.node.kind === SyntaxKind.Section && firstOfKind(outer, SyntaxKind.SectionName);
  const isField = !!name && doc.slice(name) === 'FIELDS';
  for (const child of childrenOf(outer)) {
    if (child.node.kind === SyntaxKind.Entry) {
      yield { entry: child, isField };
    }
    if (HOLDS_ENTRIES.has(child.node.kind)) {
      yield* entriesIn(doc, child);
    }
  }
}

/** Does this text have as many captions as there are options? A comma between inch marks can be read in two ways, and then it does. */
export function fitsOptions(options: string, caption: string): boolean {
  const members = possibleNumbers(options);
  return possibleNumbers(caption).some((count) => members.includes(count));
}
const possibleNumbers = (list: string) => [numberOfCaptions(list), optionMembers(list).length];
const numberOfCaptions = (caption: string) => caption.split(',').length;
export const isOnlyNote = (caption: string) => ONLY_A_NOTE.test(caption);

/** SEM-058. A control may leave out the last options, but then in every language. */
export function* optionCaptionProblems(
  doc: CalDocument,
  entry: Placed,
  isField: boolean,
): Generator<TranslationProblem> {
  const properties = childrenOfKind(entry, SyntaxKind.Property)
    .filter(({ node }) => !node.hasProblem)
    .map(propertyParts);
  const contentOf = (wanted: string) => properties.find(({ name }) => doc.slice(name) === wanted)?.content;
  const options = contentOf('OptionString');
  const captions = contentOf('OptionCaptionML');
  if (!options || captions?.node.kind !== SyntaxKind.LanguageList) {
    return;
  }
  const texts = [...captionsIn(doc, captions)];
  const members = numberOfCaptions(doc.slice(options));
  const most = Math.max(...texts.map(({ text }) => numberOfCaptions(doc.slice(text))));
  const wanted = isField ? members : Math.min(members, most);
  for (const { language, text } of texts) {
    const count = numberOfCaptions(doc.slice(text));
    if (count !== wanted && !fitsOptions(doc.slice(options), doc.slice(text))) {
      const details = [language ? `The ${language} text` : 'This text', `${count}`, `${wanted}`];
      yield { code: 'option-captions-differ', start: text.start, end: endOf(text), details };
    }
  }
}

function* captionsIn(doc: CalDocument, captions: Placed): Generator<{ language: string; text: Placed }> {
  for (const caption of eachOfKind(captions, SyntaxKind.LanguageText)) {
    const text = firstOfKind(caption, SyntaxKind.Text);
    const code = firstOfKind(caption, SyntaxKind.LangCode);
    const language = code ? doc.slice(code) : '';
    if (text && language !== NOTE && !isOnlyNote(doc.slice(text))) {
      yield { language, text };
    }
  }
}
