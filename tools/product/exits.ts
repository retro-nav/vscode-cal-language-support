import { compiledObjects, compiledOf, listingOf, objectsWithCode } from './cronus.ts';

/** In a listing only the head of a function or trigger stands at the beginning of a line. */
const NEXT_ROUTINE = /\n(?=\S)/;
const RETURNS_SOMETHING = /\)[^()\r\n]*:[^()\r\n]*$/;
const COMMENTS_AND_TEXTS = /\/\/[^\r\n]*|\{[^}]*\}|'(?:[^'\r\n]|'')*'/g;
const EXIT_WITH_VALUE = /\bEXIT\s*\(/gi;

export interface ExitCounts {
  /** Functions and triggers without a return value. */
  returningNothing: number;
  exitsWhereNothingIsReturned: number;
  exitsWhereSomethingIsReturned: number;
}

/** Where `EXIT(value)` stands in CRONUS (STM-041). */
export function countExits(): ExitCounts {
  const counts: ExitCounts = { returningNothing: 0, exitsWhereNothingIsReturned: 0, exitsWhereSomethingIsReturned: 0 };
  for (const object of objectsWithCode()) {
    for (const routine of listingOf(object).split(NEXT_ROUTINE)) {
      const [head] = routine.split(/\r?\n/, 1);
      const exits = routine.replace(COMMENTS_AND_TEXTS, '').match(EXIT_WITH_VALUE)?.length ?? 0;
      if (RETURNS_SOMETHING.test(head)) {
        counts.exitsWhereSomethingIsReturned += exits;
      } else {
        counts.returningNothing++;
        counts.exitsWhereNothingIsReturned += exits;
      }
    }
  }
  return counts;
}

/** Calls of `SKIP`, `BREAK` and `QUIT` in compiled code, and those with a `return` behind them, as `EXIT` has (STM-043). */
export function countLeavingCalls(): { calls: number; withReturn: number } {
  const code = compiledObjects()
    .filter((object) => /^(?:report|xmlport)-/.test(object))
    .map(compiledOf);
  const countOf = (pattern: RegExp) => code.reduce((sum, text) => sum + (text.match(pattern)?.length ?? 0), 0);
  return { calls: countOf(LEAVING_CALL), withReturn: countOf(LEAVING_CALL_AND_RETURN) };
}

const LEAVING_CALL = /\bcurr(?:Report|XMLport)\.(?:Skip|Break|Quit)\(\);/gi;
const LEAVING_CALL_AND_RETURN = /\bcurr(?:Report|XMLport)\.(?:Skip|Break|Quit)\(\);\s*return\b/gi;
