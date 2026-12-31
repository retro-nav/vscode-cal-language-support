import { type CalDocument, type Placed, childrenOf } from '../../document/document.ts';
import { endOf, firstOfKind } from '../../document/place-queries.ts';
import { SyntaxKind, isTrivia } from '../../syntax/kinds.ts';
import { isAboutProject, isRuleCode } from '../rules/code-rules.ts';
import { type ReportedProblemCode, isReportedCode } from './problem-list.ts';

/** `// cal-off unknown-name, too-few-arguments: why` */
const OFF = /^\/\/\s*cal-off(?![\w-])(?<codes>[^:]*)(?::(?<reason>.*))?$/i;
/** `// cal-ignore-rule commit-in-loop, nested-with`; what stands behind a colon is for people. */
const IGNORE = /^\/\/\s*cal-ignore-rule(?![\w-])(?<codes>[^:]*)(?::.*)?$/i;
const IGNORE_ANYWHERE = /cal-ignore-rule/i;

/** A comment that silences problems in a function or trigger. */
export interface Silencing {
  place: Placed;
  codes: ReportedProblemCode[];
  /** What it names and cannot silence. */
  refused: string[];
  /** What it should look like, when something is left out. */
  missing?: string;
  /** Where the only line starts in which it counts; without it, it counts in all of the function or trigger. */
  line?: number;
}

/** Lines may end with a lone CR too (FMT-004). */
export function lineStart(text: string, offset: number): number {
  let start = offset;
  while (start > 0 && text[start - 1] !== '\n' && text[start - 1] !== '\r') {
    start--;
  }
  return start;
}

export function* silencingsIn(doc: CalDocument, routine: Placed): Generator<Silencing> {
  const block = firstOfKind(routine, SyntaxKind.Block);
  if (block) {
    yield* ofRoutine(doc, block);
    yield* ofLines(doc, block);
  }
}

/** They stand behind `BEGIN`, before the first statement, where they survive an import (FMT-061), and say why (F-DIA-7). */
function* ofRoutine(doc: CalDocument, block: Placed): Generator<Silencing> {
  const [, ...inside] = childrenOf(block);
  for (const place of inside) {
    if (!isTrivia(place.node.kind)) {
      return;
    }
    const command = OFF.exec(commentAt(doc, place))?.groups;
    if (command) {
      const named = namesIn(command.codes);
      const isComplete = named.length > 0 && Boolean(command.reason?.trim());
      yield {
        place,
        codes: isComplete ? named.filter(canBeSilenced) : [],
        refused: named.filter((code) => !canBeSilenced(code)),
        ...(!isComplete && { missing: 'its code and the reason: // cal-off unknown-name: why' }),
      };
    }
  }
}

/** Each counts for the next line with code, so several may stand above it (F-RUL-11). */
function* ofLines(doc: CalDocument, block: Placed): Generator<Silencing> {
  if (!IGNORE_ANYWHERE.test(doc.text.slice(block.start, endOf(block)))) {
    return;
  }
  let above: Silencing[] = [];
  for (const token of tokensIn(block)) {
    if (!isTrivia(token.node.kind)) {
      const line = lineStart(doc.text, token.start);
      yield* above.map((silencing) => ({ ...silencing, line }));
      above = [];
      continue;
    }
    const command = IGNORE.exec(commentAt(doc, token))?.groups;
    if (command) {
      const named = namesIn(command.codes);
      above.push({
        place: token,
        codes: named.filter(canBeIgnored),
        refused: named.filter((code) => !canBeIgnored(code)),
        ...(!named.length && { missing: 'the name of the rule: // cal-ignore-rule commit-in-loop' }),
      });
    }
  }
  yield* above.map((silencing) => ({ ...silencing, line: endOf(block) }));
}

const commentAt = (doc: CalDocument, { node, start }: Placed) =>
  node.kind === SyntaxKind.LineComment ? doc.text.slice(start, start + node.width).trimEnd() : '';

const namesIn = (codes: string) =>
  codes
    .split(',')
    .map((code) => code.trim().toLowerCase())
    .filter(Boolean);

/** Without what is missing and takes no room. */
function* tokensIn(place: Placed): Generator<Placed> {
  const waiting = [place];
  for (let next = waiting.pop(); next; next = waiting.pop()) {
    if (next.node.children) {
      waiting.push(...childrenOf(next).reverse());
    } else if (next.node.width) {
      yield next;
    }
  }
}

/** Option captions and global variables never stand inside a function, and `{Locked}` says that nobody should translate a text (DCL-016). */
const NOT_SILENCED = new Set([
  'incomplete-silencing',
  'cannot-be-silenced',
  'useless-silencing',
  'option-captions-differ',
  'missing-translation',
  'unused-global',
]);

export const canBeSilenced = (code: string): code is ReportedProblemCode =>
  isReportedCode(code) && !NOT_SILENCED.has(code) && !isAboutProject(code);

/** They mark a declaration or the head of a function, and no comment in the body stands above those. */
const ABOVE_THE_BODY = new Set([
  'assigned-not-used',
  'complex-function',
  'name-hides-another',
  'placeholders-differ',
  'temporary-without-temp',
]);

/** What C/SIDE would refuse needs `cal-off` and a reason. */
const canBeIgnored = (code: string): code is ReportedProblemCode =>
  isRuleCode(code) && canBeSilenced(code) && !ABOVE_THE_BODY.has(code);
