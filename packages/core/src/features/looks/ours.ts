/** Numbers of the objects that belong to the user (F-WSP-12). None given: nobody said, so every object counts as theirs. */
export type NumberRanges = [from: number, to: number][];

const RANGE = /^\s*(\d+)\s*(?:\.\.\s*(\d+)\s*)?$/;

/** `50000..99999` or one number, as C/SIDE writes ranges. What cannot be read is left out: the editor marks it in the settings. */
export function numberRanges(written: unknown): NumberRanges {
  const entries: unknown[] = Array.isArray(written) ? written : [];
  return entries.flatMap((entry): NumberRanges => {
    const range = typeof entry === 'string' ? RANGE.exec(entry) : undefined;
    return range ? [[Number(range[1]), Number(range[2] ?? range[1])]] : [];
  });
}
export const isOwnNumber = (ranges: NumberRanges, id: number | undefined): boolean =>
  !ranges.length || id === undefined || ranges.some(([from, to]) => id >= from && id <= to);
