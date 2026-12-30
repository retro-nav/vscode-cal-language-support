// Changes one value in JSON with comments, and leaves everything else as somebody wrote it.
import type { Edit } from '../../document/rereading.ts';
import { type JsonNode, type JsonObject, behindBlanks, readJson } from './json-tree.ts';

export type JsonValue = string | number | boolean | readonly JsonValue[] | { readonly [name: string]: JsonValue };

/** `path` leads through objects; what is missing on the way is made. `undefined` removes the value with its name. */
export function changeJson(text: string, path: readonly string[], value: JsonValue | undefined): Edit[] {
  const root = readJson(text);
  return root.is === 'object' ? changeIn(text, root, path, value) : [];
}

function changeIn(
  text: string,
  object: JsonObject,
  [name, ...rest]: readonly string[],
  value: JsonValue | undefined,
): Edit[] {
  const at = object.members.findIndex(({ key }) => key.value === name);
  if (at < 0) {
    return value === undefined ? [] : [insertion(text, object, `${JSON.stringify(name)}: ${wrapped(rest, value)}`)];
  }
  const member = object.members[at].value;
  if (rest.length && member.is === 'object') {
    return changeIn(text, member, rest, value);
  }
  if (value === undefined) {
    return rest.length ? [] : removal(text, object, at);
  }
  return [{ start: member.start, end: member.end, text: wrapped(rest, value) }];
}

/** Whether these changes would take a comment away. */
export const losesComment = (text: string, edits: readonly Edit[]): boolean =>
  edits.some(({ start, end }) => /\/[/*]/.test(text.slice(start, end).replace(/"(?:[^"\\]|\\.)*"/g, '')));

export function inOneLine(value: JsonValue): string {
  if (Array.isArray(value)) {
    return `[${value.map(inOneLine).join(', ')}]`;
  }
  if (typeof value !== 'object') {
    return JSON.stringify(value);
  }
  const members = Object.entries(value).map(([name, member]) => `${JSON.stringify(name)}: ${inOneLine(member)}`);
  return members.length ? `{ ${members.join(', ')} }` : '{}';
}

const wrapped = (path: readonly string[], value: JsonValue): string =>
  inOneLine(path.reduceRight<JsonValue>((inner, name) => ({ [name]: inner }), value));

/** As the first member, because behind the last one a comma would be missing, and a comment may stand there. */
function insertion(text: string, object: JsonObject, member: string): Edit {
  const opened = object.start + 1;
  const [first] = object.members;
  const newLine = text.includes('\r\n') ? '\r\n' : '\n';
  if (!first) {
    const isWhole = object.end - object.start === 2;
    return { start: opened, end: opened, text: isWhole ? `${newLine}  ${member}${newLine}` : ` ${member} ` };
  }
  const indent = /[\r\n]([ \t]*)$/.exec(text.slice(object.start, first.key.start));
  // What is said behind the bracket is about all of it.
  const start = opened + (indent ? (/^[ \t]*\/\/[^\r\n]*/.exec(text.slice(opened))?.[0].length ?? 0) : 0);
  return { start, end: start, text: `${indent ? newLine + indent[1] : ' '}${member},` };
}

function commaBehind(text: string, { end }: JsonNode): number | undefined {
  const at = behindBlanks(text, end);
  return text[at] === ',' ? at : undefined;
}

/** With the comma that is not needed any more, and with its line when nothing else stands there. */
function removal(text: string, { members }: JsonObject, at: number): Edit[] {
  const { key, value } = members[at];
  const comma = commaBehind(text, value);
  const end = comma === undefined ? value.end : comma + 1;
  const before = /(?:^|\r?\n)[ \t]*$/.exec(text.slice(0, key.start));
  const isAlone = before && /^[ \t]*(?:\r?\n|$)/.test(text.slice(end));
  const edits: Edit[] = [{ start: isAlone ? before.index : key.start, end, text: '' }];
  const previous = comma === undefined && at > 0 ? commaBehind(text, members[at - 1].value) : undefined;
  if (previous !== undefined) {
    edits.unshift({ start: previous, end: previous + 1, text: '' });
  }
  return edits;
}
