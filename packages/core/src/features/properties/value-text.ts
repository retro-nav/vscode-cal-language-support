/** How many parentheses are open at the end of this text; negative when more are closed than opened. */
export function depthOf(text: string): number {
  let depth = 0;
  for (const sign of text) {
    if (sign === '(') {
      depth++;
    } else if (sign === ')') {
      depth--;
    }
  }
  return depth;
}

/** Up to a parenthesis that was opened before: of something unfinished, the parser takes the end of what is around it too. */
export function balanced(text: string): string {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') {
      depth++;
    } else if (text[i] === ')') {
      depth--;
      if (depth < 0) {
        return text.slice(0, i);
      }
    }
  }
  return text;
}

export type ConstantWord = 'FILTER' | 'CONST';
const opening = (word: ConstantWord) => new RegExp(`(?:=|\\b(?:FIELD|UPPERLIMIT)\\s*\\()\\s*(?=${word}\\s*\\()`, 'gi');
const OPENINGS: Record<ConstantWord, RegExp> = { FILTER: opening('FILTER'), CONST: opening('CONST') };

/** Is the last `FILTER(` still open? Members and groups in it have parentheses of their own, and a name may hold the word itself. */
export function isInside(text: string, word: ConstantWord): boolean {
  const last = [...text.matchAll(OPENINGS[word])].at(-1);
  return !!last && depthOf(text.slice(last.index + last[0].length)) > 0;
}
