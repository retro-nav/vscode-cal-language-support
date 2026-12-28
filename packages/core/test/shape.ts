import {
  type CalDocument,
  type Green,
  SyntaxKind,
  type OutlineItem,
  type Placed,
  childrenOf,
  isReservedWord,
  isTrivia,
  kindName,
} from '../src/index.ts';

const LABEL: Record<number, string> = {
  [SyntaxKind.TableReference]: 'T',
  [SyntaxKind.ElementReference]: 'E',
  [SyntaxKind.FieldReference]: 'F',
  [SyntaxKind.OptionMember]: 'O',
  [SyntaxKind.LanguageText]: 'L',
  [SyntaxKind.ObjectReference]: 'Obj',
  [SyntaxKind.Filter]: 'Where',
  [SyntaxKind.Sorting]: 'Sort',
  [SyntaxKind.Order]: 'Order',
  [SyntaxKind.Permission]: 'P',
  [SyntaxKind.NotUnderstood]: 'GAP',
  [SyntaxKind.Type]: 'Type',
  [SyntaxKind.DeclarationNumber]: '#',
  [SyntaxKind.Modifier]: 'Mod',
  [SyntaxKind.TextConst]: 'Text',
  [SyntaxKind.AttributeArgument]: 'A',
  [SyntaxKind.ReturnValue]: 'Ret',
  [SyntaxKind.Parameter]: 'Par',
  [SyntaxKind.CaseLine]: 'Line',
  [SyntaxKind.CaseElse]: 'CaseElse',
  [SyntaxKind.IfStatement]: 'If',
  [SyntaxKind.CaseStatement]: 'Case',
  [SyntaxKind.Call]: 'Call',
  [SyntaxKind.Assignment]: 'Set',
  [SyntaxKind.BreakStatement]: 'Break',
  [SyntaxKind.RepeatStatement]: 'Repeat',
  [SyntaxKind.ForEachStatement]: 'ForEach',
  [SyntaxKind.ForStatement]: 'For',
  [SyntaxKind.ExitStatement]: 'Exit',
  [SyntaxKind.RelationTarget]: 'To',
};
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

/** How a node was understood: every operation in brackets, everything else labelled. Spaces and comments are left out. */
export function shape(doc: CalDocument, place: Placed): string {
  const { kind, children } = place.node;
  if (!children) {
    return tokenShape(kind, doc.slice(place));
  }
  const parts = [...childrenOf(place)].filter(({ node }) => !isTrivia(node.kind)).map((child) => shape(doc, child));
  switch (kind) {
    case SyntaxKind.Comparison:
    case SyntaxKind.Sum:
    case SyntaxKind.Product:
      return binaryShape(parts);
    case SyntaxKind.Unary:
      return parts.reduceRight((operand, operator) => `(${operator.trim()} ${operand})`);
    case SyntaxKind.Parenthesized:
      return parts.slice(1, -1).join('');
    default: {
      const label = LABEL[kind];
      const content = oneLine(parts.join(''));
      return label ? `${label}<${content}>` : content;
    }
  }
}
function tokenShape(kind: number, text: string): string {
  if (kind === SyntaxKind.Missing) {
    return '¤';
  }
  return isReservedWord(kind) || kind === SyntaxKind.Word ? ` ${text.toUpperCase()} ` : text;
}
/** Operands and operators in turn, read from the left (EXP-002). */
function binaryShape(parts: string[]): string {
  let left = parts[0];
  for (let i = 1; i < parts.length; i += 2) {
    left = `(${left} ${parts[i].trim()} ${parts[i + 1] ?? ''})`;
  }
  return left;
}

/** Every node and token, in the order of the text. */
export function* walk(doc: CalDocument): Generator<Placed> {
  const waiting: Placed[] = [{ node: doc.root, start: 0 }];
  for (let place = waiting.pop(); place; place = waiting.pop()) {
    yield place;
    if (!place.node.children) {
      continue;
    }
    const children = [...childrenOf(place)];
    for (let i = children.length - 1; i >= 0; i--) {
      waiting.push(children[i]);
    }
  }
}

export const outlineLines = (items: OutlineItem[], indent = ''): string[] =>
  items.flatMap(({ kind, name, detail, children }) => [
    `${indent}${kind} ${name}${detail ? ` | ${detail}` : ''}`,
    ...outlineLines(children, `${indent}  `),
  ]);

/** A tree as one string, for comparing two of them. */
export function dump(root: Green): string {
  const parts: string[] = [];
  const waiting: (Green | string)[] = [root];
  for (let next = waiting.pop(); next !== undefined; next = waiting.pop()) {
    if (typeof next === 'string') {
      parts.push(next);
      continue;
    }
    const { kind, width, problems, children } = next;
    parts.push(`${kindName(kind)}:${width}${problems ? JSON.stringify(problems) : ''}`);
    if (children) {
      parts.push('(');
      waiting.push(')');
      for (let i = children.length - 1; i >= 0; i--) {
        waiting.push(children[i]);
      }
    }
  }
  return parts.join(' ');
}
