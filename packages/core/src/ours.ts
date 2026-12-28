/** Numbers of the objects that belong to the user (F-WSP-12). None given: nobody said, so every object counts as theirs. */
export type NumberRanges = [from: number, to: number][];

/** `50000..99999` or one number, as C/SIDE writes ranges. What cannot be read is left out: the editor marks it in the settings. */
export function numberRanges(written: unknown): NumberRanges {
  return (Array.isArray(written) ? written : []).flatMap((w): NumberRanges => {
    const m = typeof w === 'string' && /^\s*(\d+)\s*(?:\.\.\s*(\d+)\s*)?$/.exec(w);
    return m ? [[Number(m[1]), Number(m[2] ?? m[1])]] : [];
  });
}
export const isOurs = (ranges: NumberRanges, id: number | undefined) =>
  !ranges.length || id === undefined || ranges.some(([from, to]) => id >= from && id <= to);
