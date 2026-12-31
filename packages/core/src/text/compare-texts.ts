/** By their characters and not by a language, so that every computer gives the same order. */
export const compareTexts = (a: string, b: string): number => Number(a > b) - Number(a < b);
