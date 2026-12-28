import { type CalDocument, type Placed, childrenOf } from '../../document/document.ts';
import { SyntaxKind, isTrivia } from '../../syntax/kinds.ts';
import { describeEntry } from './outline-entries.ts';
import { childrenOfKind, endOf } from '../../document/place-queries.ts';

export type OutlineKind =
  | 'object'
  | 'section'
  | 'field'
  | 'key'
  | 'group'
  | 'control'
  | 'action'
  | 'dataItem'
  | 'column'
  | 'element'
  | 'label'
  | 'menu'
  | 'function'
  | 'event'
  | 'trigger';
export interface OutlineItem {
  name: string;
  detail: string;
  kind: OutlineKind;
  start: number;
  end: number;
  nameStart: number;
  nameEnd: number;
  children: OutlineItem[];
}

/** Objects with their sections, entries nested by the indent column (FMT-042), triggers and functions (F-NAV-6). */
export const outline = (doc: CalDocument): OutlineItem[] =>
  childrenOfKind({ node: doc.root, start: 0 }, SyntaxKind.ObjectDecl).map((object) => objectItem(doc, object));

interface ItemText {
  kind: OutlineKind;
  name: string;
  detail?: string;
}
const createItem = (
  { kind, name, detail = '' }: ItemText,
  whole: Placed,
  nameAt: Placed,
  children: OutlineItem[] = [],
): OutlineItem => ({
  name: name || '?',
  detail,
  kind,
  start: whole.start,
  end: endOf(whole),
  nameStart: nameAt.start,
  nameEnd: endOf(nameAt),
  children,
});

function objectItem(doc: CalDocument, object: Placed): OutlineItem {
  const [header] = childrenOf(object);
  const [, type = '', ...rest] = [...childrenOf(header)]
    .filter(
      ({ node }) => !isTrivia(node.kind) && node.kind !== SyntaxKind.LBracket && node.kind !== SyntaxKind.RBracket,
    )
    .map((place) => doc.slice(place));
  const children = childrenOfKind(object, SyntaxKind.Section).flatMap((section) =>
    sectionItems(doc, section, type.toLowerCase()),
  );
  return createItem({ kind: 'object', name: [type, ...rest].join(' ') }, object, header, children);
}

function sectionItems(doc: CalDocument, section: Placed, objectType: string): OutlineItem[] {
  const [nameAt] = childrenOf(section);
  const name = doc.slice(nameAt);
  switch (name) {
    case 'OBJECT-PROPERTIES':
      return [];
    case 'PROPERTIES':
      return propertyItems(doc, section);
    case 'CODE':
      return [...childrenOf(section)]
        .filter(({ node }) => node.kind === SyntaxKind.Function || node.kind === SyntaxKind.EventHandler)
        .map((place) => routineItem(doc, place));
    default: {
      const nested = childrenOfKind(section, SyntaxKind.Section).flatMap((inner) =>
        sectionItems(doc, inner, objectType),
      );
      const children = [...nested, ...entryItems(doc, section, name, objectType)];
      return children.length ? [createItem({ kind: 'section', name }, section, nameAt, children)] : [];
    }
  }
}

/** Triggers, and the actions of a page. */
function propertyItems(doc: CalDocument, owner: Placed): OutlineItem[] {
  return childrenOfKind(owner, SyntaxKind.Property).flatMap((property) => {
    const [nameAt, ...rest] = childrenOf(property);
    const body = rest.find(({ node }) => node.kind === SyntaxKind.TriggerBody || node.kind === SyntaxKind.ActionList);
    if (!body) {
      return [];
    }
    if (body.node.kind === SyntaxKind.TriggerBody) {
      return [createItem({ kind: 'trigger', name: doc.slice(nameAt) }, property, nameAt)];
    }
    const actions = entryItems(doc, body, 'ACTIONS', '');
    return actions.length ? [createItem({ kind: 'section', name: 'ACTIONS' }, property, nameAt, actions)] : [];
  });
}

function routineItem(doc: CalDocument, place: Placed): OutlineItem {
  const names: string[] = [];
  let nameAt = place;
  let detail = '';
  for (const child of childrenOf(place)) {
    if (child.node.kind === SyntaxKind.Parameters) {
      break;
    }
    if (child.node.kind === SyntaxKind.Ident || child.node.kind === SyntaxKind.QuotedIdent) {
      names.push(unquote(doc.slice(child)));
      nameAt = child;
    } else if (child.node.kind === SyntaxKind.Local) {
      detail = 'local';
    }
  }
  const kind = place.node.kind === SyntaxKind.EventHandler ? 'event' : 'function';
  return createItem({ kind, name: names.join('::'), detail }, place, nameAt);
}
const unquote = (text: string) => (text.startsWith('"') ? text.replace(/^"|"$/g, '') : text);

function entryItems(doc: CalDocument, owner: Placed, section: string, objectType: string): OutlineItem[] {
  const top: OutlineItem[] = [];
  const open: { indent: number; item: OutlineItem }[] = [];
  for (const entry of childrenOfKind(owner, SyntaxKind.Entry)) {
    const { nameColumn, indent, ...text } = describeEntry(doc, entry, section, objectType);
    const nameAt = nameColumn?.node.width ? nameColumn : entry;
    const item = createItem(text, entry, nameAt, propertyItems(doc, entry));
    while (open.length && open[open.length - 1].indent >= indent) {
      open.pop();
    }
    const siblings = open.at(-1)?.item.children ?? top;
    siblings.push(item);
    open.push({ indent: Number.isNaN(indent) ? 0 : indent, item });
  }
  top.forEach(widen);
  return top;
}

/** A parent covers what is nested in it; editors rely on that. */
function widen(item: OutlineItem): number {
  for (const child of item.children) {
    item.end = Math.max(item.end, widen(child));
  }
  return item.end;
}
