const TIMES = 8;
const RUNS = 3;

/**
 * How much longer the work takes with eight times as much to do: about 8 if every part takes the same time, and 64 if every part looks at all
 * the others. Unlike seconds, this says the same on a computer that is busy.
 */
export function growth(work: (size: number) => void, size: number): number {
  const timeOnce = (count: number) => {
    const start = performance.now();
    work(count);
    return performance.now() - start;
  };
  // Other programs only add time, so the shortest is the nearest to the truth.
  const time = (count: number) => Math.min(...Array.from({ length: RUNS }, () => timeOnce(count)));
  time(size); // the first run also compiles the program
  return time(size * TIMES) / time(size);
}

/** Between the two, with room for a busy computer. */
export const MOST_GROWTH = 25;
