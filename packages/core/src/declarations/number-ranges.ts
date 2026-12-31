/** Numbers of the objects that belong to the user (F-WSP-12). None given: nobody said, so every object counts as theirs. */
export type NumberRanges = [from: number, to: number][];

const RANGE = /^\s*(\d+)\s*(?:\.\.\s*(\d+)\s*)?$/;

/** `50000..99999` or one number, as C/SIDE writes ranges. What cannot be read is left out: the editor marks it in the settings. */
export function numberRanges(written: unknown): NumberRanges {
  const entries: unknown[] = Array.isArray(written) ? written : [];
  return entries.map(numberRange).filter((range) => range !== undefined);
}
export function numberRange(written: unknown): NumberRanges[number] | undefined {
  const range = typeof written === 'string' ? RANGE.exec(written) : undefined;
  return range ? [Number(range[1]), Number(range[2] ?? range[1])] : undefined;
}
export const isInRanges = (ranges: NumberRanges, id: number): boolean =>
  ranges.some(([from, to]) => id >= from && id <= to);

export const isOwnNumber = (ranges: NumberRanges, id: number | undefined): boolean =>
  !ranges.length || id === undefined || isInRanges(ranges, id);
