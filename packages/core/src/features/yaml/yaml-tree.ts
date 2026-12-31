// YAML as the same tree as JSON, with the place of everything in it, so that a mistake can be marked where it is.
import { type Document, type ErrorCode, type Node, isAlias, isMap, isNode, isScalar, isSeq, parseDocument } from 'yaml';
import type { TextRange } from '../../text/text-range.ts';
import { JsonError, type JsonNode } from '../json/json-tree.ts';

/** Names that stand twice are left to the checker, which marks them like every other mistake. */
export const parseYaml = (text: string): Document.Parsed =>
  parseDocument(text, { uniqueKeys: false, prettyErrors: false });

const ADVICE: { [code in ErrorCode]?: string } = {
  MULTIPLE_DOCS: 'Nothing may follow here.',
  BAD_DQ_ESCAPE: 'A \\ has a meaning of its own in a text in quotes: write / between folders.',
  RESOURCE_EXHAUSTION: 'This is nested too deep.',
};

/** Throws a `JsonError` at the first mistake. A file without any value is `null`. */
export function readYaml(text: string): JsonNode {
  try {
    const { errors, contents } = parseYaml(text);
    if (errors.length) {
      const [{ code, message, pos }] = errors;
      const start = Math.max(0, Math.min(pos[0], text.length - 1));
      const place = { start, end: Math.max(start + 1, Math.min(pos[1], text.length)) };
      throw new JsonError(ADVICE[code] ?? `${message}.`, place);
    }
    return contents ? nodeOf(contents) : { is: 'other', value: null, start: 0, end: 0 };
  } catch (error) {
    if (error instanceof RangeError) {
      throw new JsonError('This is nested too deep.', { start: 0, end: 1 }); // the stack is full
    }
    throw error;
  }
}

function placeOf({ range }: Node): TextRange {
  const [start, end] = range ?? [0, 0];
  return { start, end };
}

function nodeOf(node: Node): JsonNode {
  const place = placeOf(node);
  if (isMap(node)) {
    return { is: 'object', members: node.items.map(({ key, value }) => memberOf(key, value)), ...place };
  }
  if (isSeq(node)) {
    return { is: 'list', items: node.items.filter(isNode).map(nodeOf), ...place };
  }
  if (isAlias(node)) {
    throw new JsonError('A * in front has a meaning of its own in YAML: write this in quotes.', place);
  }
  if (!isScalar(node)) {
    throw new JsonError('This cannot stand here.', place);
  }
  return typeof node.value === 'string'
    ? { is: 'text', value: node.value, ...place }
    : { is: 'other', value: node.value as number | boolean | null, written: node.source, ...place };
}

function memberOf(key: unknown, value: unknown) {
  if (!isScalar(key)) {
    throw new JsonError('A name is missing here.', isNode(key) ? placeOf(key) : { start: 0, end: 1 });
  }
  const place = placeOf(key);
  const read = isNode(value) ? nodeOf(value) : undefined;
  return {
    key: { is: 'text' as const, value: String(key.source ?? key.value), ...place },
    // Where nothing stands behind a name, the name is what can be marked.
    value: read && read.end > read.start ? read : { is: 'other' as const, value: null, ...place },
  };
}
