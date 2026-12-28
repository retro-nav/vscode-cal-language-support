/** CRONUS goes up to `%12`. */
const VALUE = /%(1\d|[1-9])/g;
/** Without `%20`, which may be `%2` and a zero, or a blank in an address: nobody has shown what NAV makes of it. */
const CERTAIN_VALUE = /%(1\d|[1-9](?!\d))/g;
/** `#1####` and `@1@@@@` in the text of a window. A single sign, as in `Pier #1`, is more likely a number. */
const WINDOW_FIELD = /(?<!#)#+[1-9]#+|(?<!#)##+[1-9]|(?<!@)@+[1-9]@+|(?<!@)@@+[1-9]/g;

const numbersIn = (text: string, placeholder: RegExp): number[] =>
  [...text.matchAll(placeholder)].map(([, number]) => Number(number));

/** The numbers behind `%`, in the order of the text (DCL-015), also those that are in doubt. */
export const valueNumbersIn = (text: string): number[] => numbersIn(text, VALUE);
/** For checks, which say nothing in doubt (SEM-100). */
export const certainValueNumbersIn = (text: string): number[] => numbersIn(text, CERTAIN_VALUE);

/** Every placeholder once, whatever its length: `%1`, `#2`, `@3` (DCL-015). */
export function placeholdersIn(text: string): Set<string> {
  const values = certainValueNumbersIn(text).map((number) => `%${number}`);
  const fields = [...text.matchAll(WINDOW_FIELD)].map(([field]) => `${field[0]}${field.replace(/\D/g, '')}`);
  return new Set([...values, ...fields]);
}
