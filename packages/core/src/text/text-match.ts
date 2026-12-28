/** How many characters the pattern takes in this text; 0 when it does not match. */
export const matchLength = (pattern: RegExp, text: string): number => pattern.exec(text)?.[0].length ?? 0;
