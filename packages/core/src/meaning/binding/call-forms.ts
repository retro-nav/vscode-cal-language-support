import type { Bound, Meaning } from './binding.ts';

/** How many arguments one form of a function takes. */
export interface ArgumentCount {
  least: number;
  most: number;
}

/** The forms of a function; none for everything else. The user's functions have no optional parameters. */
export function formsOf(meaning: Meaning): ArgumentCount[] {
  switch (meaning.is) {
    case 'function': {
      const { length } = meaning.function.parameters;
      return [{ least: length, most: length }];
    }
    case 'platform function':
      return meaning.function.signatures.map(({ params }) => ({
        least: params.filter((parameter) => !parameter.optional).length,
        most: params.some((parameter) => parameter.repeats) ? Number.POSITIVE_INFINITY : params.length,
      }));
    default:
      return [];
  }
}

export const takes = (meaning: Meaning, given: number): boolean =>
  formsOf(meaning).some(({ least, most }) => given >= least && given <= most);

/** The platform's function is called where the number of arguments fits only that one (RES-002). */
export function chosenByArguments(meant: Bound, given: number): Bound {
  const { hides, meaning, unsure, through, temporary } = meant;
  const isClash = meaning.is === 'function' && hides?.meaning.is === 'platform function';
  return isClash && !takes(meaning, given) && takes(hides.meaning, given)
    ? { ...hides, unsure, through, temporary }
    : meant;
}
