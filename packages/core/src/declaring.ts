import type { ObjectDeclaration } from './declarations.ts';
import { type CalDocument, type Edit, type Placed, childrenOf } from './document.ts';
import { K } from './kinds.ts';
import { fold } from './platform.ts';
import { OBJECT_KINDS } from './types.ts';

/** From the whole text down to the character before the cursor. */
export function pathTo(doc: CalDocument, offset: number): Placed[] {
  const path: Placed[] = [{ node: doc.root, start: 0 }];
  for (;;) {
    let next: Placed | undefined;
    for (const c of childrenOf(path[path.length - 1])) {
      if (c.start < offset && c.start + c.node.width >= offset) {
        next = c;
        break;
      }
    }
    if (!next) {
      return path;
    }
    path.push(next);
    if (!next.node.children) {
      return path;
    }
  }
}
const has = (path: Placed[], ...kinds: number[]) => path.some((p) => kinds.includes(p.node.kind));
const lineStart = (text: string, at: number) => {
  while (at > 0 && !/[\r\n]/.test(text[at - 1])) {
    at--;
  }
  return at;
};
const inCodeSection = (doc: CalDocument, path: Placed[]) =>
  path.some(
    (p) =>
      p.node.kind === K.Section &&
      [...childrenOf(p)].some((c) => c.node.kind === K.SectionName && doc.slice(c) === 'CODE'),
  );

/** Types of variables, as they are written (TYP-001, TYP-002). */
export const VARIABLE_TYPES = [
  'Boolean',
  'Integer',
  'BigInteger',
  'Decimal',
  'Byte',
  'Char',
  'Option',
  'Text',
  'Code',
  'Date',
  'Time',
  'DateTime',
  'Duration',
  'Record',
  'RecordRef',
  'FieldRef',
  'KeyRef',
  'RecordID',
  'Codeunit',
  'Page',
  'Report',
  'XMLport',
  'Query',
  'TestPage',
  'TestRequestPage',
  'Dialog',
  'File',
  'InStream',
  'OutStream',
  'BigText',
  'GUID',
  'DateFormula',
  'Variant',
  'DotNet',
  'Automation',
  'OCX',
  'FilterPageBuilder',
  'Notification',
  'SessionSettings',
  'TextConst',
  'TEMPORARY',
  'ARRAY',
];

/** The type that is being written at the cursor: its first word, or behind `Record` the object (F-CMP-6). The word goes from `start` to `end`, behind the cursor too. */
export interface TypeAt {
  start: number;
  end: number;
  typed: string /** `Record` was written, and an object follows. */;
  word?: string /** `Table` */;
  objects?: string;
}
// No two parts of it can take the same blanks: a long line of them would be tried in every way.
const DECLARED =
  /(?:^|[;()])\s*(?:VAR\s+)?(?:(?:"[^"]*"|[\p{L}_][\p{L}\d_]*)\s*)?(?:@-?\d+\s*)?:\s*(?:ARRAY\s*\[[\d,\s]*\]\s*OF\s+)?(?:TEMPORARY\s+)?((?:[^\s:;()'[\]][^:;()'[\]]*)?)$/iu;
export function typeAt(doc: CalDocument, offset: number): TypeAt | undefined {
  const line = doc.text.slice(lineStart(doc.text, offset), offset);
  const written = DECLARED.exec(line)?.[1];
  if (written === undefined) {
    return undefined;
  }
  const path = pathTo(doc, offset);
  if (
    has(path, K.Block, K.TextConst, K.Attribute, K.DocumentationTrigger, K.LineComment, K.BlockComment) ||
    !(has(path, K.TriggerBody) || inCodeSection(doc, path))
  ) {
    return undefined;
  }
  const of = /^([A-Za-z]+)\s+(.*)$/.exec(written);
  const end = (typed: string) =>
    offset +
    ((typed.startsWith('"') ? /^[^"\r\n;]*"/ : /^[\p{L}\p{N}_]*/u).exec(doc.text.slice(offset, offset + 200))?.[0]
      .length ?? 0);
  if (!of) {
    return /^[A-Za-z]*$/.test(written)
      ? { start: offset - written.length, end: end(written), typed: written }
      : undefined;
  }
  const objects = OBJECT_KINDS[fold(of[1])];
  if (!objects) {
    return undefined;
  }
  return { start: offset - of[2].length, end: end(of[2]), typed: of[2], word: of[1], objects };
}

function numbers(place: Placed, doc: CalDocument, found: number[] = []): number[] {
  for (const p of childrenOf(place)) {
    if (p.node.kind === K.DeclarationNumber) {
      for (const n of childrenOf(p)) {
        if (n.node.kind === K.Integer) {
          found.push(Number(doc.slice(n)));
        }
      }
    } else if (p.node.children && p.node.kind !== K.Block && p.node.kind !== K.Type) {
      numbers(p, doc, found);
    }
  }
  return found;
}
/** Behind the last number, so that none is ever used again (DCL-004). */
const free = (used: number[], first: number) => used.reduce((a, b) => Math.max(a, b), first - 1) + 1;

/** How a local variable is added to the function or trigger around the cursor. Undefined where there is none. */
export function newLocal(doc: CalDocument, offset: number): ((name: string, type: string) => Edit) | undefined {
  const { text } = doc;
  const routine = pathTo(doc, offset).findLast(
    (p) => p.node.kind === K.Function || p.node.kind === K.EventHandler || p.node.kind === K.TriggerBody,
  );
  if (!routine) {
    return undefined;
  }
  const parts = [...childrenOf(routine)];
  const block = parts.find((p) => p.node.kind === K.Block);
  const vars = parts.findLast((p) => p.node.kind === K.VarSection);
  if (!block || offset < block.start) {
    return undefined;
  }
  const used = parts.flatMap((p) =>
    p.node.kind === K.Parameters || p.node.kind === K.ReturnValue || p.node.kind === K.VarSection
      ? numbers(p, doc)
      : [],
  );
  const number = free(used, 1000);
  const eol = /\r\n|\n|\r/.exec(text.slice(routine.start))?.[0] ?? '\r\n';
  /** As far to the right as the character at `at`. */
  const column = (at: number) => text.slice(lineStart(text, at), at).replace(/[^\s]/g, ' ');
  const declared = (name: string, type: string) => `${name}@${number} : ${type};`;
  if (!vars) {
    const pad = column(block.start);
    return (name, type) => ({
      start: block.start,
      end: block.start,
      text: `VAR${eol}${pad}  ${declared(name, type)}${eol}${pad}`,
    });
  }
  const inside = [...childrenOf(vars)];
  const last = inside.findLast((p) => p.node.kind === K.VarDecl);
  if (last) {
    const semicolon = [...childrenOf(last)].findLast((p) => p.node.kind === K.Semicolon);
    if (!semicolon) {
      return undefined; // it is not finished
    }
    let at = semicolon.start + 1;
    const rest = /^[^\r\n]*/.exec(text.slice(at))![0];
    if (/^\s*(?:\/\/.*)?$/.test(rest)) {
      at += rest.length;
    }
    return (name, type) => ({ start: at, end: at, text: `${eol}${column(last.start)}${declared(name, type)}` });
  }
  const word = inside.find((p) => p.node.kind === K.Var);
  if (!word) {
    return undefined;
  }
  const at = word.start + word.node.width;
  return (name, type) => ({ start: at, end: at, text: `${eol}${column(word.start)}  ${declared(name, type)}` });
}

/** The name C/AL code gives a variable of an object: `Sales Header` → `SalesHeader`. */
export function variableName(object: string, isTaken: (name: string) => boolean): string {
  const words = object
    .normalize('NFC')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join('');
  const base = /^\p{L}/u.test(words) ? words : `_${words}`;
  let name = base;
  for (let n = 2; isTaken(name); n++) {
    name = `${base}${n}`;
  }
  return name;
}

/** Another variable follows, so this is no place between functions. */
const VARIABLE_NEXT = /^(?:\s|\/\/[^\r\n]*(?:[\r\n]|$)|\{[^}]*\})*(?:"[^"\r\n]*"|[\p{L}_][\p{L}\d_]*)@-?\d+\s*:/u;
/** Between the functions of an object: where a new one can be written, and a free number for it. `[` may be typed already. */
export function functionAt(
  doc: CalDocument,
  offset: number,
): { start: number; end: number; typed: string; number: number; object: string } | undefined {
  const from = lineStart(doc.text, offset);
  const typed = /^\s*(\[?[A-Za-z]*)$/.exec(doc.text.slice(from, offset))?.[1];
  if (typed === undefined) {
    return undefined;
  }
  // The editor closes a bracket by itself, and then it is an attribute of the next function.
  const rest = /^[^\r\n]*/.exec(doc.text.slice(offset))![0];
  const closed = typed.startsWith('[') && rest.startsWith(']') ? 1 : 0;
  if (
    rest.slice(closed).trim() ||
    VARIABLE_NEXT.test(doc.text.slice(offset + rest.length, offset + rest.length + 2000))
  ) {
    return undefined;
  }
  const path = pathTo(doc, offset);
  const object = path.find((p) => p.node.kind === K.ObjectDecl);
  if (
    !object ||
    !inCodeSection(doc, path) ||
    (has(path, K.Function, K.EventHandler) && !(closed && has(path, K.Attribute))) ||
    has(path, K.Block, K.TextConst, K.BlockComment, K.DocumentationTrigger)
  ) {
    return undefined;
  }
  const section = path.find((p) => p.node.kind === K.Section)!;
  const used: number[] = [];
  const brace = [...childrenOf(section)].find((p) => p.node.kind === K.LBrace);
  if (!brace || offset <= brace.start) {
    return undefined;
  }
  for (const f of childrenOf(section)) {
    if (f.node.kind === K.Function || f.node.kind === K.EventHandler) {
      for (const p of childrenOf(f)) {
        if (p.node.kind === K.DeclarationNumber) {
          for (const n of childrenOf(p)) {
            if (n.node.kind === K.Integer) {
              used.push(Number(doc.slice(n)));
            }
          }
        }
      }
    }
  }
  const header = [...childrenOf(object)].find((p) => p.node.kind === K.ObjectHeader);
  const words = header ? [...childrenOf(header)].filter((p) => p.node.kind === K.Word).map((p) => doc.slice(p)) : [];
  return { start: offset - typed.length, end: offset + closed, typed, number: free(used, 1), object: words[1] ?? '' };
}
/** The word for a variable of an object: `Table` → `Record`. */
export const typeWord = (o: Pick<ObjectDeclaration, 'type'>) => (o.type === 'Table' ? 'Record' : o.type);
