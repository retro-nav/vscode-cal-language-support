import { isDigit, isEol, isNamePart, isNameStart } from '../../text/chars.ts';
import { reservedWords } from '../../syntax/lexer.ts';

/** C/SIDE writes quotes around these too (LEX-010). */
const QUOTED = new Set(['BREAK', 'FUNCTION', 'SECURITYFILTERING']);
const reserved = new Set(reservedWords);

/** A name as it is written in code. Letters outside a–z get quotes, because nobody has shown that they need none (LEX-005). */
export function asWrittenInCode(name: string): string {
  const word = name.toUpperCase();
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !reserved.has(word) && !QUOTED.has(word) ? name : `"${name}"`;
}

export interface WordRange {
  start: number;
  end: number;
  quoted: boolean;
}

/** Where the word at the cursor begins and ends. Undefined where none can be written: behind a closed name, in a text, in a number. */
export function wordAt(text: string, offset: number): WordRange | undefined {
  // Texts and names end on their line (LEX-002, LEX-032).
  const line = lineStart(text, offset);
  const context = contextAt(text, line, offset);
  if (context.is === 'name') {
    return { start: context.start, end: quotedNameEnd(text, offset), quoted: true };
  }
  return context.is === 'code' ? plainWordAt(text, line, offset) : undefined;
}

function lineStart(text: string, offset: number): number {
  let start = offset;
  while (start > 0 && !isEol(text.charCodeAt(start - 1))) {
    start--;
  }
  return start;
}

const CLOSING: Record<string, string | undefined> = { '"': '"', "'": "'", '{': '}' };

/** In code, in a quoted name that is still open, or where no name can stand. */
function contextAt(
  text: string,
  line: number,
  offset: number,
): { is: 'code' } | { is: 'name'; start: number } | { is: 'elsewhere' } {
  const before = text.slice(line, offset);
  for (let i = 0; i < before.length; i++) {
    const isComment = before[i] === '/' && text[line + i + 1] === '/';
    if (isComment) {
      return { is: 'elsewhere' };
    }
    const closing = CLOSING[before[i]];
    if (!closing) {
      continue;
    }
    const end = before.indexOf(closing, i + 1);
    const isName = closing === '"';
    if (end < 0) {
      return isName ? { is: 'name', start: line + i } : { is: 'elsewhere' };
    }
    if (isName && end === before.length - 1) {
      return { is: 'elsewhere' };
    }
    i = end;
  }
  return { is: 'code' };
}

const startsComment = (text: string, at: number) => text[at] === '{' || text.startsWith('//', at);

/** The name goes on to its quote, unless that one opens another name. */
function quotedNameEnd(text: string, offset: number): number {
  let firstQuote = -1;
  let isInName = true;
  let isInString = false;
  for (let i = offset; i < text.length && !isEol(text.charCodeAt(i)); i++) {
    if (!isInName && !isInString && startsComment(text, i)) {
      break;
    }
    if (text[i] === "'") {
      isInString = !isInString;
    } else if (text[i] === '"' && !isInString) {
      isInName = !isInName;
      firstQuote = firstQuote < 0 ? i : firstQuote;
    }
  }
  return isInName ? offset : firstQuote + 1;
}

function plainWordAt(text: string, line: number, offset: number): WordRange | undefined {
  let start = offset;
  while (start > line && isNamePart(text.charCodeAt(start - 1))) {
    start--;
  }
  const isNumber = start < offset ? !isNameStart(text.charCodeAt(start)) : isDigit(text.charCodeAt(offset));
  if (isNumber) {
    return undefined;
  }
  let end = offset;
  while (end < text.length && isNamePart(text.charCodeAt(end))) {
    end++;
  }
  return { start, end, quoted: false };
}
