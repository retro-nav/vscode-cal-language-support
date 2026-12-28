/** How a thing is used at one place, as bits: thousands of places travel between threads as rows of numbers. */
export const DECLARED = 1;
export const WRITTEN = 2;
/** The record is temporary, so the database stays as it is. */
export const TEMPORARY = 4;
