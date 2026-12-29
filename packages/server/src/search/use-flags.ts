/** How a thing is used at one place, as bits: thousands of places travel between threads as rows of numbers. */
export const DECLARED = 1;
export const WRITTEN = 2;
/** The record is temporary, so the database stays as it is. */
export const TEMPORARY = 4;
/** The name is given here although its scope has it already (SEM-004). */
export const REPEATED = 8;
/** Nobody has shown which of two things the name means (OQ-14). */
export const UNPROVEN = 16;
