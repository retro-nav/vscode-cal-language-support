import {
  type CalDocument,
  type Green,
  K,
  type OutlineItem,
  type Placed,
  childrenOf,
  isTrivia,
  kindName,
} from '../src/index.ts';

const LABEL: Record<number, string> = {
  [K.TableReference]: 'T',
  [K.ElementReference]: 'E',
  [K.FieldReference]: 'F',
  [K.OptionMember]: 'O',
  [K.LanguageText]: 'L',
  [K.ObjectReference]: 'Obj',
  [K.Filter]: 'Where',
  [K.Sorting]: 'Sort',
  [K.Order]: 'Order',
  [K.Permission]: 'P',
  [K.NotUnderstood]: 'GAP',
  [K.Type]: 'Type',
  [K.DeclarationNumber]: '#',
  [K.Modifier]: 'Mod',
  [K.TextConst]: 'Text',
  [K.AttributeArgument]: 'A',
  [K.ReturnValue]: 'Ret',
  [K.Parameter]: 'Par',
  [K.CaseLine]: 'Line',
  [K.CaseElse]: 'CaseElse',
  [K.IfStatement]: 'If',
  [K.CaseStatement]: 'Case',
  [K.Call]: 'Call',
  [K.Assignment]: 'Set',
  [K.BreakStatement]: 'Break',
  [K.RepeatStatement]: 'Repeat',
  [K.ForEachStatement]: 'ForEach',
  [K.ForStatement]: 'For',
  [K.ExitStatement]: 'Exit',
  [K.RelationTarget]: 'To',
};
/** How a node was understood: every operation in brackets, everything else labelled. Spaces and comments are left out. */
export function shape(doc: CalDocument, place: Placed): string {
  const { node } = place;
  if (!node.children) {
    if (node.kind === K.Missing) {
      return '¤';
    }
    const text = doc.slice(place);
    return (node.kind >= K.And && node.kind <= K.Xor) || node.kind === K.Word ? ` ${text.toUpperCase()} ` : text;
  }
  const parts = [...childrenOf(place)].filter((c) => !isTrivia(c.node.kind)).map((c) => shape(doc, c));
  const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();
  if (node.kind === K.Comparison || node.kind === K.Sum || node.kind === K.Product) {
    let left = parts[0];
    for (let i = 1; i < parts.length; i += 2) {
      left = `(${left} ${parts[i].trim()} ${parts[i + 1] ?? ''})`;
    }
    return left;
  }
  if (node.kind === K.Unary) {
    return parts.reduceRight((right, op) => `(${op.trim()} ${right})`);
  }
  if (node.kind === K.Parenthesized) {
    return parts.slice(1, -1).join('');
  }
  const label = LABEL[node.kind];
  return label ? `${label}<${tidy(parts.join(''))}>` : tidy(parts.join(''));
}

export function* walk(doc: CalDocument): Generator<Placed> {
  const stack: Placed[] = [{ node: doc.root, start: 0 }];
  while (stack.length) {
    const p = stack.pop()!;
    yield p;
    if (!p.node.children) {
      continue;
    }
    const inside = [...childrenOf(p)];
    for (let i = inside.length - 1; i >= 0; i--) {
      stack.push(inside[i]);
    }
  }
}
export const outlineLines = (items: OutlineItem[], indent = ''): string[] =>
  items.flatMap((i) => [
    `${indent}${i.kind} ${i.name}${i.detail ? ` | ${i.detail}` : ''}`,
    ...outlineLines(i.children, `${indent}  `),
  ]);

/** Two trees in one string each, for comparing. */
export function dump(node: Green): string {
  const out: string[] = [];
  const stack: (Green | string)[] = [node];
  while (stack.length) {
    const n = stack.pop()!;
    if (typeof n === 'string') {
      out.push(n);
      continue;
    }
    out.push(`${kindName(n.kind)}:${n.width}${n.problems ? JSON.stringify(n.problems) : ''}`);
    if (n.children) {
      out.push('(');
      stack.push(')');
      for (let i = n.children.length - 1; i >= 0; i--) {
        stack.push(n.children[i]);
      }
    }
  }
  return out.join(' ');
}
