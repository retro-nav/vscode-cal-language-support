import type { LanguageText } from './constant.ts';

const NOTE = '@@@';

/** The text in the development language, or else the first (DCL-010). */
export function shownText(texts: LanguageText[]): LanguageText | undefined {
  const shown = texts.filter((text) => text.language !== NOTE);
  return shown.find((text) => text.language === 'ENU') ?? shown[0];
}

/** What is said to the translator (DCL-012). */
export const translatorNote = (texts: LanguageText[]): string =>
  texts.find((text) => text.language === NOTE)?.text ?? '';
