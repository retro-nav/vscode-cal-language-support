// Changes values in YAML. Comments, order, quotes and blank lines stay; blanks inside of a line may become uniform.
import { type Document, Lexer, isCollection, isScalar } from 'yaml';
import type { Edit } from '../../document/rereading.ts';
import { parseYaml } from './yaml-tree.ts';

export type YamlValue = string | number | boolean | readonly YamlValue[] | { readonly [name: string]: YamlValue };
export interface YamlChange {
  path: readonly string[];
  /** `undefined` removes the value with its name. */
  value: YamlValue | undefined;
}

/** `text` has to be free of mistakes. What is missing on the way to a value is made. */
export function changeYaml(text: string, changes: readonly YamlChange[]): Edit[] {
  const document = parseYaml(text);
  const needed = changes.filter(({ path, value }) => value !== undefined || document.hasIn(path));
  if (!needed.length) {
    return [];
  }
  for (const { path, value } of needed) {
    if (value === undefined) {
      document.deleteIn(path);
    } else {
      put(document, path, value);
    }
  }
  return changedLines(text, written(document, text));
}

function put(document: Document.Parsed, path: readonly string[], value: YamlValue) {
  for (let depth = 0; depth < path.length; depth++) {
    const way = path.slice(0, depth);
    const node = depth ? document.getIn(way, true) : document.contents;
    if (isCollection(node) && !node.items.length) {
      node.flow = false; // `{}` grows into lines
    } else if (depth && isScalar(node) && node.value === null) {
      const empty = document.createNode({});
      empty.flow = false;
      empty.commentBefore = node.commentBefore ?? node.comment;
      document.setIn(way, empty);
    }
  }
  const old = document.getIn(path, true);
  if (typeof value !== 'object') {
    document.setIn(path, value);
    return;
  }
  const node = document.createNode(value);
  if (isCollection(old) && isCollection(node)) {
    node.flow = old.flow;
  }
  document.setIn(path, node);
}

/** As the file was written before, as far as that can be told. */
function written(document: Document.Parsed, text: string): string {
  const result = document.toString({
    lineWidth: 0,
    flowCollectionPadding: /[[{] /.test(text),
    indentSeq: !/:[ \t]*\r?\n- /.test(text),
  });
  return text.includes('\r\n') ? result.replace(/\r?\n/g, '\r\n') : result;
}

/** One edit from the first line that differs to the last one. */
function changedLines(before: string, after: string): Edit[] {
  const old = before.split(/(?<=\n)/);
  const now = after.split(/(?<=\n)/);
  const shortest = Math.min(old.length, now.length);
  let first = 0;
  while (first < shortest && old[first] === now[first]) {
    first++;
  }
  let last = 0;
  while (last < shortest - first && old.at(-1 - last) === now.at(-1 - last)) {
    last++;
  }
  const start = old.slice(0, first).join('').length;
  const end = before.length - old.slice(old.length - last).join('').length;
  const text = now.slice(first, now.length - last).join('');
  return start === end && !text ? [] : [{ start, end, text }];
}

const commentsIn = (text: string) =>
  [...new Lexer().lex(text)].filter((token) => token.startsWith('#')).map((comment) => comment.trimEnd());

/** Whether a comment of `before` is gone. */
export function losesComment(before: string, after: string): boolean {
  const left = commentsIn(after);
  return commentsIn(before).some((comment) => {
    const at = left.indexOf(comment);
    left.splice(at, at < 0 ? 0 : 1);
    return at < 0;
  });
}
