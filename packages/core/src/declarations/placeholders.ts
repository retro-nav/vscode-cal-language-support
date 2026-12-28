/** CRONUS goes up to `%12`; `%20` is more likely a blank in an address. */
const VALUE = /%(1\d|[1-9])/g;
/** `#1####` and `@1@@@@` in the text of a window. A single sign, as in `Pier #1`, is more likely a number. */
const WINDOW_FIELD = /#+[1-9]#+|##+[1-9]|@+[1-9]@+|@@+[1-9]/g;

/** The numbers behind `%`, in the order of the text (DCL-015). */
export const valueNumbersIn = (text: string): number[] => [...text.matchAll(VALUE)].map(([, number]) => Number(number));

/** Every placeholder once, whatever its length: `%1`, `#2`, `@3` (DCL-015). */
export function placeholdersIn(text: string): Set<string> {
  const values = valueNumbersIn(text).map((number) => `%${number}`);
  const fields = [...text.matchAll(WINDOW_FIELD)].map(([field]) => `${field[0]}${field.replace(/\D/g, '')}`);
  return new Set([...values, ...fields]);
}
