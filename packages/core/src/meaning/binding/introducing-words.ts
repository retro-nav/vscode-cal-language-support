import { hasStatics, optionTypes, platformOption, staticOwners } from '../../platform/platform.ts';
import { wordTable } from '../../platform/word-table.ts';
import { foldCase } from '../../text/fold-case.ts';

const TYPES_BY_WORD = {
  database: 'Table',
  codeunit: 'Codeunit',
  page: 'Page',
  report: 'Report',
  xmlport: 'XMLport',
  query: 'Query',
};
/** The type of the objects whose names follow: `DATABASE::Customer` (RES-022). */
export const OBJECT_WORDS = wordTable(TYPES_BY_WORD);

/** Words that may stand before a platform function (RES-002, RES-005). */
const FUNCTION_PREFIXES = new Set(['system', 'dialog', 'file']);
export const isFunctionPrefix = (word: string) => FUNCTION_PREFIXES.has(foldCase(word));

/** Has it no meaning of its own, but gives one to the name behind it? */
export const isIntroducing = (word: string) =>
  OBJECT_WORDS[foldCase(word)] !== undefined ||
  isFunctionPrefix(word) ||
  platformOption(word) !== undefined ||
  hasStatics(word);

export function* introducingWords(): Generator<string> {
  for (const word of [...Object.keys(TYPES_BY_WORD), ...FUNCTION_PREFIXES]) {
    yield word.toUpperCase();
  }
  yield* staticOwners();
  yield* optionTypes();
}
