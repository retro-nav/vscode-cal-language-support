/** CRONUS goes up to `%12`. */
const VALUE = /%(1\d|[1-9])/g;
/** Without `%20` and `%2F`, which may be a sign in an address: nobody has shown what NAV makes of them. */
const CERTAIN_VALUE = /%(1\d|[1-9])(?![\dA-F])/gi;
/** `#1####` and `@1@@@@` in the text of a window. A single sign, as in `Pier #1`, is more likely a number. */
const WINDOW_FIELD = /(?<!#)#+[1-9]#+|(?<!#)##+[1-9]|(?<!@)@+[1-9]@+|(?<!@)@@+[1-9]/g;

const numbersIn = (text: string, placeholder: RegExp): number[] =>
  [...text.matchAll(placeholder)].map(([, number]) => Number(number));

/** The numbers behind `%`, in the order of the text (DCL-015), also those that are in doubt. */
export const valueNumbersIn = (text: string): number[] => numbersIn(text, VALUE);
/** For checks, which say nothing in doubt (SEM-100). */
export const certainValueNumbersIn = (text: string): number[] => numbersIn(text, CERTAIN_VALUE);

const windowFieldsIn = (text: string): string[] =>
  [...text.matchAll(WINDOW_FIELD)].map(([field]) => `${field[0]}${field.replace(/\D/g, '')}`);

const asPlaceholders = (numbers: number[], text: string): Set<string> =>
  new Set([...numbers.map((number) => `%${number}`), ...windowFieldsIn(text)]);

/** Every placeholder once, whatever its length: `%1`, `#2`, `@3` (DCL-015). */
export const certainPlaceholdersIn = (text: string) => asPlaceholders(certainValueNumbersIn(text), text);
/** The same with those that are in doubt. */
export const possiblePlaceholdersIn = (text: string) => asPlaceholders(valueNumbersIn(text), text);
