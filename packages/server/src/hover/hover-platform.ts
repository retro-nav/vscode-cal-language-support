import type { PlatformFunction, PlatformParameter } from '@cal/core';
import { calBlock, documentationLink, escapeMarkdown } from './markdown.ts';

const MAX_SIGNATURES = 4;
type Signature = PlatformFunction['signatures'][number];

export function platformFunctionText(platformFunction: PlatformFunction, owner: string): string[] {
  const { signatures, description, stops, undocumented, docs, name } = platformFunction;
  const called = receiver(platformFunction, owner) + name;
  const parts = [calBlock(...signatures.slice(0, MAX_SIGNATURES).map((signature) => signatureText(called, signature)))];
  if (description) {
    parts.push(escapeMarkdown(description));
  }
  if (stops) {
    parts.push(
      'If you do not use its result, a failure stops the code with an error. If you use it, the code goes on.',
    );
  }
  if (undocumented) {
    parts.push('Known to C/SIDE, but Microsoft does not describe it.');
  }
  if (docs) {
    parts.push(documentationLink(docs));
  }
  return parts;
}

/** What stands before the name, with its dot. */
function receiver({ form, owners }: PlatformFunction, owner: string): string {
  if (form === 'static') {
    return `${owners[0]}.`;
  }
  return form === 'method' && owner ? `${owner}.` : '';
}

/** Optional parameters nest: `NAME(a[, b[, c]])`. */
function signatureText(called: string, { params, returns }: Signature): string {
  const parameters = params.map((parameter, i) => parameterText(parameter, i === 0)).join('');
  const closing = ']'.repeat(params.filter((parameter) => parameter.optional).length);
  const result = returns?.type ? ` : ${returns.type}` : '';
  return `${returns?.optional ? '[Ok := ] ' : ''}${called}(${parameters}${closing})${result}`;
}

function parameterText({ name, type, optional, byRef, repeats }: PlatformParameter, isFirst: boolean): string {
  const before = `${optional ? '[' : ''}${isFirst ? '' : ', '}${byRef ? 'VAR ' : ''}`;
  const shownType = type && type !== 'Any' ? ` : ${type}` : '';
  return `${before}${name}${shownType}${repeats ? ', …' : ''}`;
}
