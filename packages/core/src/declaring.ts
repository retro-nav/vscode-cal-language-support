import type { ObjectDeclaration } from './declarations.ts';
import { type CalDocument, type Edit, type Placed, childrenOf } from './document.ts';
import { K } from './kinds.ts';
import { kindOfObject } from './object-lookup.ts';
import { childrenOfKind, endOf, firstOfKind } from './place-queries.ts';
import { fold } from './platform.ts';
import { OBJECT_KINDS } from './types.ts';

// ---- where the cursor is

/** From the whole text down to the character before the cursor. */
export function pathTo(doc: CalDocument, offset: number): Placed[] {
  const path: Placed[] = [];
  let inner: Placed | undefined = { node: doc.root, start: 0 };
  while (inner) {
    path.push(inner);
    inner = childBefore(inner, offset);
  }
  return path;
}

function childBefore(place: Placed, offset: number): Placed | undefined {
  for (const child of childrenOf(place)) {
    if (child.start < offset && endOf(child) >= offset) {
      return child;
    }
  }
  return undefined;
}

const isInside = (path: Placed[], ...kinds: number[]) => path.some(({ node }) => kinds.includes(node.kind));

function isInCodeSection(doc: CalDocument, path: Placed[]): boolean {
  return path.some((place) => {
    const name = place.node.kind === K.Section ? firstOfKind(place, K.SectionName) : undefined;
    return name !== undefined && doc.slice(name) === 'CODE';
  });
}

function lineStart(text: string, offset: number): number {
  let start = offset;
  while (start > 0 && !/[\r\n]/.test(text[start - 1])) {
    start--;
  }
  return start;
}

function restOfLine(text: string, offset: number): string {
  let end = offset;
  while (end < text.length && !/[\r\n]/.test(text[end])) {
    end++;
  }
  return text.slice(offset, end);
}

// ---- types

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

/** The word for a variable of an object: `Table` → `Record`. */
export const typeWord = ({ type }: Pick<ObjectDeclaration, 'type'>) => kindOfObject(type);

/** The type that is being written at the cursor: its first word, or behind `Record` the object (F-CMP-6). The word goes from `start` to `end`, behind the cursor too. */
export interface TypeAt {
  start: number;
  end: number;
  typed: string;
  /** `Record` was written, and an object follows. */
  word?: string;
  /** The type of the objects that can follow: `Table`. */
  objects?: string;
}

// No two parts of it can take the same blanks: a long line of them would be tried in every way.
const DECLARED =
  /(?:^|[;()])\s*(?:VAR\s+)?(?:(?:"[^"]*"|[\p{L}_][\p{L}\d_]*)\s*)?(?:@-?\d+\s*)?:\s*(?:ARRAY\s*\[[\d,\s]*\]\s*OF\s+)?(?:TEMPORARY\s+)?((?:[^\s:;()'[\]][^:;()'[\]]*)?)$/iu;

export function typeAt(doc: CalDocument, offset: number): TypeAt | undefined {
  const written = DECLARED.exec(doc.text.slice(lineStart(doc.text, offset), offset))?.[1];
  if (written === undefined || !canDeclareVariable(doc, pathTo(doc, offset))) {
    return undefined;
  }
  const range = (typed: string) => ({ start: offset - typed.length, end: endOfWord(doc.text, offset, typed), typed });
  const reference = /^([A-Za-z]+)\s+(.*)$/.exec(written);
  if (!reference) {
    return /^[A-Za-z]*$/.test(written) ? range(written) : undefined;
  }
  const [, word, object] = reference;
  const objects = OBJECT_KINDS[fold(word)];
  return objects ? { ...range(object), word, objects } : undefined;
}

function canDeclareVariable(doc: CalDocument, path: Placed[]): boolean {
  if (isInside(path, K.Block, K.TextConst, K.Attribute, K.DocumentationTrigger, K.LineComment, K.BlockComment)) {
    return false;
  }
  return isInside(path, K.TriggerBody) || isInCodeSection(doc, path);
}

const LONGEST_NAME = 200;
/** What is typed goes on behind the cursor: a quoted name to its quote. */
function endOfWord(text: string, offset: number, typed: string): number {
  const rest = typed.startsWith('"') ? /^[^"\r\n;]*"/ : /^[\p{L}\p{N}_]*/u;
  return offset + (rest.exec(text.slice(offset, offset + LONGEST_NAME))?.[0].length ?? 0);
}

// ---- numbers of declarations

/** `Name@1000`: the numbers of what is declared here, but not those inside blocks and types. */
function declarationNumbers(doc: CalDocument, place: Placed): number[] {
  const found: number[] = [];
  for (const child of childrenOf(place)) {
    const { kind, children } = child.node;
    if (kind === K.DeclarationNumber) {
      found.push(...integersIn(doc, child));
    } else if (children && kind !== K.Block && kind !== K.Type) {
      found.push(...declarationNumbers(doc, child));
    }
  }
  return found;
}

const integersIn = (doc: CalDocument, place: Placed) =>
  [...childrenOfKind(place, K.Integer)].map((integer) => Number(doc.slice(integer)));

/** Behind the last number, so that none is ever used again (DCL-004). */
const freeNumber = (used: number[], first: number) =>
  used.reduce((largest, number) => Math.max(largest, number), first - 1) + 1;

// ---- a new variable

const FIRST_LOCAL = 1000;

/** Where a declaration is written, and what stands around it. */
interface Insertion {
  at: number;
  before: string;
  after: string;
}

/** How a local variable is added to the function or trigger around the cursor. Undefined where there is none. */
export function newLocal(doc: CalDocument, offset: number): ((name: string, type: string) => Edit) | undefined {
  const routine = pathTo(doc, offset).findLast(
    ({ node }) => node.kind === K.Function || node.kind === K.EventHandler || node.kind === K.TriggerBody,
  );
  const block = routine && firstOfKind(routine, K.Block);
  if (!block || offset < block.start) {
    return undefined;
  }
  const parts = [...childrenOf(routine)];
  const variables = parts.findLast(({ node }) => node.kind === K.VarSection);
  const eol = /\r\n|\n|\r/.exec(doc.text.slice(routine.start))?.[0] ?? '\r\n';
  const insertion = variables ? insertionInto(doc, variables, eol) : insertionBefore(doc, block, eol);
  if (!insertion) {
    return undefined;
  }
  const used = parts
    .filter(({ node }) => node.kind === K.Parameters || node.kind === K.ReturnValue || node.kind === K.VarSection)
    .flatMap((part) => declarationNumbers(doc, part));
  const number = freeNumber(used, FIRST_LOCAL);
  const { at, before, after } = insertion;
  return (name, type) => ({ start: at, end: at, text: `${before}${name}@${number} : ${type};${after}` });
}

/** Blanks that reach as far to the right as the character at `offset`. */
const indentation = (text: string, offset: number) => text.slice(lineStart(text, offset), offset).replace(/\S/g, ' ');

function insertionBefore(doc: CalDocument, block: Placed, eol: string): Insertion {
  const indent = indentation(doc.text, block.start);
  return { at: block.start, before: `VAR${eol}${indent}  `, after: `${eol}${indent}` };
}

function insertionInto(doc: CalDocument, variables: Placed, eol: string): Insertion | undefined {
  const inside = [...childrenOf(variables)];
  const last = inside.findLast(({ node }) => node.kind === K.VarDecl);
  if (last) {
    const at = endOfVariable(doc, last);
    return at === undefined ? undefined : { at, before: `${eol}${indentation(doc.text, last.start)}`, after: '' };
  }
  const word = inside.find(({ node }) => node.kind === K.Var);
  return word && { at: endOf(word), before: `${eol}${indentation(doc.text, word.start)}  `, after: '' };
}

/** Behind its semicolon and a comment on the same line. A variable without a semicolon is not finished. */
function endOfVariable(doc: CalDocument, variable: Placed): number | undefined {
  const semicolon = [...childrenOf(variable)].findLast(({ node }) => node.kind === K.Semicolon);
  if (!semicolon) {
    return undefined;
  }
  const end = semicolon.start + 1;
  const rest = restOfLine(doc.text, end);
  return /^\s*(?:\/\/.*)?$/.test(rest) ? end + rest.length : end;
}

/** The name C/AL code gives a variable of an object: `Sales Header` → `SalesHeader`. */
export function variableName(object: string, isTaken: (name: string) => boolean): string {
  const words = object
    .normalize('NFC')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join('');
  const base = /^\p{L}/u.test(words) ? words : `_${words}`;
  let name = base;
  for (let suffix = 2; isTaken(name); suffix++) {
    name = `${base}${suffix}`;
  }
  return name;
}

// ---- a new function

/** Another variable follows, so this is no place between functions. */
const VARIABLE_NEXT = /^(?:\s|\/\/[^\r\n]*(?:[\r\n]|$)|\{[^}]*\})*(?:"[^"\r\n]*"|[\p{L}_][\p{L}\d_]*)@-?\d+\s*:/u;
const LOOK_AHEAD = 2000;

/** Between the functions of an object: where a new one can be written, and a free number for it. `[` may be typed already. */
export function functionAt(
  doc: CalDocument,
  offset: number,
): { start: number; end: number; typed: string; number: number; object: string } | undefined {
  const { text } = doc;
  const typed = /^\s*(\[?[A-Za-z]*)$/.exec(text.slice(lineStart(text, offset), offset))?.[1];
  if (typed === undefined) {
    return undefined;
  }
  const rest = restOfLine(text, offset);
  // The editor closes a bracket by itself, and then it is an attribute of the next function.
  const isClosed = typed.startsWith('[') && rest.startsWith(']');
  const end = isClosed ? offset + 1 : offset;
  const nextLine = offset + rest.length;
  if (text.slice(end, nextLine).trim() || VARIABLE_NEXT.test(text.slice(nextLine, nextLine + LOOK_AHEAD))) {
    return undefined;
  }
  const path = pathTo(doc, offset);
  const object = path.find(({ node }) => node.kind === K.ObjectDecl);
  const section = path.find(({ node }) => node.kind === K.Section);
  if (!object || !section || !isBetweenFunctions(doc, path, isClosed)) {
    return undefined;
  }
  const brace = firstOfKind(section, K.LBrace);
  if (!brace || offset <= brace.start) {
    return undefined;
  }
  const number = freeNumber(functionNumbers(doc, section), 1);
  return { start: offset - typed.length, end, typed, number, object: objectType(doc, object) };
}

function isBetweenFunctions(doc: CalDocument, path: Placed[], isClosedAttribute: boolean): boolean {
  if (!isInCodeSection(doc, path) || isInside(path, K.Block, K.TextConst, K.BlockComment, K.DocumentationTrigger)) {
    return false;
  }
  return !isInside(path, K.Function, K.EventHandler) || (isClosedAttribute && isInside(path, K.Attribute));
}

function functionNumbers(doc: CalDocument, section: Placed): number[] {
  return [...childrenOf(section)]
    .filter(({ node }) => node.kind === K.Function || node.kind === K.EventHandler)
    .flatMap((routine) => [...childrenOfKind(routine, K.DeclarationNumber)])
    .flatMap((number) => integersIn(doc, number));
}

/** The second word of `OBJECT Table 18 Customer`. */
function objectType(doc: CalDocument, object: Placed): string {
  const header = firstOfKind(object, K.ObjectHeader);
  const type = header && [...childrenOfKind(header, K.Word)][1];
  return type ? doc.slice(type) : '';
}
