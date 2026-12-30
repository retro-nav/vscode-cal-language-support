import { type CalDocument, type Placed, childrenOf } from '../../document/document.ts';
import { endOf, firstOfKind } from '../../document/place-queries.ts';
import { SyntaxKind, isTrivia } from '../../syntax/kinds.ts';
import { isAboutProject } from '../rules/code-rules.ts';
import { type ReportedProblemCode, isReportedCode } from './problem-list.ts';

/** `// cal-off unknown-name, too-few-arguments: why` */
const COMMAND = /^\/\/\s*cal-off(?![\w-])(?<codes>[^:]*)(?::(?<reason>.*))?$/i;

/** A comment that silences problems in the function or trigger around it (F-DIA-7). */
export interface Silencing {
  place: Placed;
  codes: string[];
  hasReason: boolean;
}

/** They stand behind `BEGIN`, before the first statement, where they survive an import (FMT-061). */
export function* silencingsIn(doc: CalDocument, routine: Placed): Generator<Silencing> {
  const block = firstOfKind(routine, SyntaxKind.Block);
  if (!block) {
    return;
  }
  const [, ...inside] = childrenOf(block);
  for (const place of inside) {
    if (!isTrivia(place.node.kind)) {
      return;
    }
    const command = COMMAND.exec(doc.text.slice(place.start, endOf(place)).trimEnd())?.groups;
    if (command) {
      const codes = command.codes.split(',').map((code) => code.trim().toLowerCase());
      yield { place, codes: codes.filter(Boolean), hasReason: Boolean(command.reason?.trim()) };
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
