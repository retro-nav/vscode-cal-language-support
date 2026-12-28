import { type CalDocument, type Placed, childrenOf } from './document.ts';
import { K, isTrivia } from './kinds.ts';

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
export function outline(doc: CalDocument): OutlineItem[] {
  const items: OutlineItem[] = [];
  for (const object of childrenOf({ node: doc.root, start: 0 })) {
    if (object.node.kind !== K.ObjectDecl) {
      continue;
    }
    const parts = [...childrenOf(object)];
    const header = parts[0];
    const words = [...childrenOf(header)]
      .filter((p) => !isTrivia(p.node.kind) && p.node.kind !== K.LBracket && p.node.kind !== K.RBracket)
      .map((p) => doc.slice(p));
    const type = words[1] ?? '';
    const item = make('object', [type, ...words.slice(2)].join(' '), '', object, header);
    for (const p of parts) {
      if (p.node.kind === K.Section) {
        section(doc, p, type.toLowerCase(), item.children);
      }
    }
    items.push(item);
  }
  return items;
}

const make = (kind: OutlineKind, name: string, detail: string, whole: Placed, at: Placed): OutlineItem => ({
  name: name || '?',
  detail,
  kind,
  start: whole.start,
  end: whole.start + whole.node.width,
  nameStart: at.start,
  nameEnd: at.start + at.node.width,
  children: [],
});

function section(doc: CalDocument, place: Placed, type: string, into: OutlineItem[]) {
  const parts = [...childrenOf(place)];
  const name = doc.slice(parts[0]);
  if (name === 'OBJECT-PROPERTIES') {
    return;
  }
  if (name === 'PROPERTIES') {
    properties(doc, parts, into);
    return;
  }
  if (name === 'CODE') {
    for (const p of parts) {
      if (p.node.kind === K.Function || p.node.kind === K.EventHandler) {
        into.push(routine(doc, p));
      }
    }
    return;
  }
  const item = make('section', name, '', place, parts[0]);
  for (const p of parts) {
    if (p.node.kind === K.Section) {
      section(doc, p, type, item.children);
    }
  }
  entries(doc, parts, name, type, item.children);
  if (item.children.length) {
    into.push(item);
  }
}

/** Triggers, and the actions of a page. */
function properties(doc: CalDocument, parts: Placed[], into: OutlineItem[]) {
  for (const p of parts) {
    if (p.node.kind !== K.Property) {
      continue;
    }
    const inside = [...childrenOf(p)];
    const body = inside.find((i) => i.node.kind === K.TriggerBody || i.node.kind === K.ActionList);
    if (body?.node.kind === K.TriggerBody) {
      into.push(make('trigger', doc.slice(inside[0]), '', p, inside[0]));
    } else if (body) {
      const item = make('section', 'ACTIONS', '', p, inside[0]);
      entries(doc, [...childrenOf(body)], 'ACTIONS', '', item.children);
      if (item.children.length) {
        into.push(item);
      }
    }
  }
}

function routine(doc: CalDocument, place: Placed): OutlineItem {
  let name = '';
  let at: Placed = place;
  let detail = '';
  for (const p of childrenOf(place)) {
    if (p.node.kind === K.Ident || p.node.kind === K.QuotedIdent) {
      name += (name ? '::' : '') + unquote(doc.slice(p));
      at = p;
    } else if (p.node.kind === K.Local) {
      detail = 'local';
    } else if (p.node.kind === K.Parameters) {
      break;
    }
  }
  return make(place.node.kind === K.EventHandler ? 'event' : 'function', name, detail, place, at);
}
const unquote = (s: string) => (s.startsWith('"') ? s.replace(/^"|"$/g, '') : s);

/** The text in the development language, or else the first (DCL-010, DCL-011). */
function caption(doc: CalDocument, languages: Placed): string {
  let first = '';
  for (const l of childrenOf(languages)) {
    const parts = [...childrenOf(l)];
    const text = parts.find((p) => p.node.kind === K.Text);
    const code = parts.find((p) => p.node.kind === K.LangCode);
    if (!text) {
      continue;
    }
    const raw = doc.slice(text).trim();
    const plain = (/^".*"$/s.test(raw) ? raw.slice(1, -1).replace(/""/g, '"') : raw).replace(/\s+/g, ' ').slice(0, 60);
    if (code && doc.slice(code) === 'ENU') {
      return plain;
    }
    first ||= plain;
  }
  return first;
}

function entries(doc: CalDocument, parts: Placed[], sectionName: string, type: string, into: OutlineItem[]) {
  const open: { indent: number; item: OutlineItem }[] = [];
  for (const p of parts) {
    if (p.node.kind !== K.Entry) {
      continue;
    }
    const inside = [...childrenOf(p)];
    const columns: Placed[] = [];
    let last: Placed | undefined;
    for (const i of inside) {
      if (i.node.kind === K.Column || i.node.kind === K.FieldList || i.node.kind === K.Missing) {
        last = i;
      } else if (i.node.kind === K.Semicolon || i.node.kind === K.RBrace) {
        if (last) {
          columns.push(last);
        }
        last = undefined;
      } else if (i.node.kind === K.Property) {
        break;
      }
    }
    if (last) {
      columns.push(last); // its ';' is missing
    }
    const text = (n: number) => (columns[n] ? doc.slice(columns[n]) : '');
    const property = (name: string) => {
      for (const i of inside) {
        if (i.node.kind !== K.Property) {
          continue;
        }
        const [n, , ...value] = [...childrenOf(i)];
        if (doc.slice(n).toLowerCase() !== name) {
          continue;
        }
        const languages = value.find((v) => v.node.kind === K.LanguageList);
        if (languages) {
          return caption(doc, languages);
        }
        return value
          .filter((v) => v.node.kind !== K.Semicolon)
          .map((v) => doc.slice(v))
          .join('')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 60);
      }
      return '';
    };
    let kind: OutlineKind = 'control';
    let name = '';
    let detail = '';
    let at = 0;
    let indent = 0;
    switch (sectionName) {
      case 'FIELDS':
        kind = 'field';
        name = text(2);
        detail = `${text(0)} ${text(3)}`;
        at = 2;
        break;
      case 'KEYS':
        kind = 'key';
        name = text(1).replace(/\s+/g, ' ');
        at = 1;
        break;
      case 'FIELDGROUPS':
        kind = 'group';
        name = text(1);
        detail = text(2);
        at = 1;
        break;
      case 'LABELS':
        kind = 'label';
        name = text(1);
        at = 1;
        break;
      case 'DATASET':
        kind = text(2) === 'DataItem' ? 'dataItem' : 'column';
        name = text(3) || property('dataitemtable') || property('sourceexpr');
        detail = text(2);
        at = text(3) ? 3 : 2;
        indent = Number(text(1));
        break;
      case 'ELEMENTS':
        if (type === 'query') {
          kind = text(2) === 'DataItem' ? 'dataItem' : 'column';
          name = text(3) || property('dataitemtable') || property('datasource');
          detail = text(2);
          at = text(3) ? 3 : 2;
        } else {
          kind = 'element';
          name = text(2);
          detail = `${text(3)} ${text(4)}`;
          at = 2;
        }
        indent = Number(text(1));
        break;
      case 'MENUNODES':
        kind = 'menu';
        name = property('captionml') || property('name') || text(0);
        detail = text(0);
        at = 0;
        break;
      default:
        kind = sectionName === 'ACTIONS' ? 'action' : 'control';
        name =
          property('name') ||
          property('captionml') ||
          property('sourceexpr') ||
          property('pagepartid') ||
          property('actioncontainertype') ||
          property('containertype') ||
          text(2);
        detail = text(2);
        at = 2;
        indent = Number(text(1));
    }
    const item = make(kind, name, detail, p, columns[at]?.node.width ? columns[at] : { node: p.node, start: p.start });
    if (item.nameEnd > item.end) {
      item.nameEnd = item.end;
    }
    properties(doc, inside, item.children);
    while (open.length && open[open.length - 1].indent >= indent) {
      open.pop();
    }
    (open.length ? open[open.length - 1].item.children : into).push(item);
    open.push({ indent: Number.isNaN(indent) ? 0 : indent, item });
  }
  if (
    sectionName === 'FIELDS' ||
    sectionName === 'KEYS' ||
    sectionName === 'FIELDGROUPS' ||
    sectionName === 'LABELS' ||
    sectionName === 'MENUNODES'
  ) {
    return;
  }
  // A parent covers what is nested in it; editors rely on that.
  const widen = (i: OutlineItem): number => {
    for (const c of i.children) {
      i.end = Math.max(i.end, widen(c));
    }
    return i.end;
  };
  into.forEach(widen);
}
