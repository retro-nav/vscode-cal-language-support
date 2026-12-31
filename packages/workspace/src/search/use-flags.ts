/** How a thing is used at one place, as bits: thousands of places travel between threads as rows of numbers. `Use` says it to everybody else. */
export const DECLARED = 1;
/** The record is temporary, so the database stays as it is. */
export const TEMPORARY = 4;
/** The name is given here although its scope has it already (SEM-004). */
export const REPEATED = 8;
/** Nobody has shown which of two things the name means (OQ-14). */
export const UNPROVEN = 16;
/** In the attribute of a function: that names something, and does not call it (DCL-041, OBJ-062). Only said where rows are wanted. */
export const IN_ATTRIBUTE = 32;
/** In the handler of an event, which is no function of the object (DCL-045). Only said where rows are wanted. */
export const IN_EVENT_HANDLER = 64;
