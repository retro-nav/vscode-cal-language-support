import elementCatalog from '../../../catalog/elements.json' with { type: 'json' };
import imageCatalog from '../../../catalog/images.json' with { type: 'json' };
import propertyCatalog from '../../../catalog/properties.json' with { type: 'json' };
import type { Workspace } from './binder.ts';
import { pathTo } from './declaring.ts';
import { type ObjectDeclaration, declarations } from './declarations.ts';
import { CalDocument, type Placed, childrenOf } from './document.ts';
import { K, isTrivia } from './kinds.ts';
import { type PlatformTrigger, fold, platformTrigger } from './platform.ts';
import { valueKind } from './property-kinds.ts';
import { units } from './scopes.ts';
import { COLUMNS, QUERY_COLUMNS } from './structure.ts';
import { type Wanted, namesField, valueBindings } from './values.ts';

export interface PlatformProperty {
  name: string /** In our own words. */;
  description?: string;
  appliesTo?: string[];
  values?: string[];
  docs?: string;
}
interface Element {
  element: string;
  properties: string[];
  triggers?: string[];
  topics: Record<string, string>;
}
const properties = Map.groupBy(propertyCatalog.items as PlatformProperty[], (p) => fold(p.name));
const elements = new Map((elementCatalog.items as unknown as Element[]).map((e) => [fold(e.element), e]));

/** What a property means on this element: some names mean several things. */
export function platformProperty(name: string, element = ''): PlatformProperty | undefined {
  const all = properties.get(fold(name));
  const topic = Object.entries(elements.get(fold(element))?.topics ?? {}).find(([n]) => fold(n) === fold(name))?.[1];
  return all?.find((p) => p.docs === topic) ?? all?.[0];
}
/** Properties that take `Yes` and `No` in tables, and an expression on the controls of a page (PRP-001). */
const CONDITIONS = new Set(['visible', 'enabled', 'editable', 'hidevalue', 'showmandatory', 'quickentry']);
export const valuesOf = (name: string, element: string): string[] => {
  if (element.startsWith('page/') && CONDITIONS.has(fold(name))) {
    return ['TRUE', 'FALSE'];
  }
  if (fold(name) === 'image') {
    return element === 'page/Action' || element === 'page/ActionGroup' ? (imageCatalog.items as string[]) : [];
  }
  return platformProperty(name, element)?.values ?? [];
};

/** Where the cursor is in a list of properties. */
export type PropertyAt = {
  element: string /** Properties and triggers that stand there already, in lower case. */;
  present: Set<string>;
  start: number;
  end: number;
} & (
  | { is: 'name' }
  | { is: 'value'; property: string; place: Placed; container: Placed; object: Placed; section: string }
);

/** The name of a property at a place, or its value. Undefined in code, in columns, and where the kind of the entry is not known. */
export function propertyAt(doc: CalDocument, offset: number): PropertyAt | undefined {
  const path = pathTo(doc, offset);
  const at = path.findLastIndex((p) => p.node.kind === K.Entry || isSection(p));
  const container = path[at];
  const object = path.find((p) => p.node.kind === K.ObjectDecl);
  if (!container || !object) {
    return undefined;
  }
  const sections = path
    .slice(0, at + 1)
    .filter(isSection)
    .map((p) => sectionName(doc, p));
  const section = sections[sections.length - 1];
  const type = sections.includes('REQUESTPAGE') || section === 'ACTIONS' ? 'Page' : typeOfObject(doc, object);
  const element =
    container.node.kind === K.Entry
      ? entryElement(doc, container, section, type, offset)
      : section === 'PROPERTIES'
        ? fold(type)
        : undefined;
  if (!element || !elements.has(fold(element))) {
    return undefined;
  }
  const all = [...childrenOf(container)].filter((p) => p.node.kind === K.Property); // Blanks behind a value belong to no property, but without a semicolon its next word is written there.
  const written =
    path.slice(at + 1).find((p) => p.node.kind === K.Property) ??
    all.findLast((p) => p.start + p.node.width < offset && !doc.text.slice(p.start + p.node.width, offset).trim());
  // It may hold its semicolon, and behind that the next one begins.
  const said = written ? doc.slice(written).trimEnd() : '';
  const closed =
    written && [...childrenOf(written)].some((p) => p.node.kind === K.TriggerBody)
      ? /\bEND;$/i.test(said)
      : said.endsWith(';');
  const property = written && closed && offset >= written.start + said.length ? undefined : written;
  const nameOf = (p: Placed) => [...childrenOf(p)][0];
  const present = new Set(all.filter((p) => p.start !== property?.start).map((p) => fold(doc.slice(nameOf(p)))));
  const found = { element: elements.get(fold(element))!.element, present };
  if (property) {
    const [name, eq] = childrenOf(property);
    const end = name.start + name.node.width;
    if (offset <= end) {
      return { ...found, is: 'name', start: name.start, end };
    }
    if (path.some((p) => p.node.kind === K.TriggerBody) || !eq || offset <= eq.start) {
      return undefined;
    }
    return {
      ...found,
      is: 'value',
      property: doc.slice(name),
      place: property,
      container,
      object,
      section,
      start: eq.start + eq.node.width,
      end: property.start + property.node.width,
    };
  }
  const braces = [...childrenOf(container)].filter(
    (p) => p.node.width && (p.node.kind === K.LBrace || p.node.kind === K.RBrace),
  );
  const last = braces[braces.length - 1];
  if (!braces.length || offset <= braces[0].start || (last.node.kind === K.RBrace && offset > last.start)) {
    return undefined;
  }
  // A name that is only half written is no property yet.
  const before = /(^|[;{}])\s*([A-Za-z][A-Za-z:]*)?$/.exec(
    doc.text.slice(Math.max(container.start, offset - 500), offset),
  );
  if (!before || (before[1] === '{' && container.node.kind === K.Entry)) {
    return undefined;
  }
  const typed = before[2]?.length ?? 0;
  const rest = /^[A-Za-z:]*/.exec(doc.text.slice(offset, offset + 50))![0];
  return {
    ...found,
    is: 'name',
    start: offset - typed,
    end: offset + (typed && !doc.text.slice(offset + rest.length).startsWith('=') ? rest.length : 0),
  };
}
/** The actions of a page are the value of its property `ActionList`, and written like a section. */
const isSection = (p: Placed) => p.node.kind === K.Section || p.node.kind === K.ActionList;
function sectionName(doc: CalDocument, section: Placed) {
  if (section.node.kind === K.ActionList) {
    return 'ACTIONS';
  }
  for (const p of childrenOf(section)) {
    if (p.node.kind === K.SectionName) {
      return doc.slice(p);
    }
  }
  return '';
}
function typeOfObject(doc: CalDocument, object: Placed) {
  const header = [...childrenOf(object)].find((p) => p.node.kind === K.ObjectHeader);
  return header
    ? ([...childrenOf(header)].filter((p) => p.node.kind === K.Word).map((p) => doc.slice(p))[1] ?? '')
    : '';
}
/** The entry of the catalog for one of a section, when the cursor is behind its columns (FMT-041). */
function entryElement(
  doc: CalDocument,
  entry: Placed,
  section: string,
  type: string,
  offset: number,
): string | undefined {
  const columns: string[] = [];
  const wanted = section === 'ELEMENTS' && type === 'Query' ? QUERY_COLUMNS : COLUMNS[section];
  let last = '';
  for (const p of childrenOf(entry)) {
    if (p.start >= offset || columns.length === wanted) {
      break;
    }
    if (p.node.kind === K.Semicolon) {
      columns.push(last);
      last = '';
    } else if (p.node.kind === K.Column) {
      last = doc.slice(p);
    }
  }
  if (!wanted || columns.length < wanted) {
    return undefined;
  }
  switch (section) {
    case 'FIELDS':
      return `field/${/^[A-Za-z]*/.exec(columns[3])![0]}`;
    case 'KEYS':
      return 'key';
    case 'CONTROLS':
    case 'ACTIONS':
      return `page/${columns[2]}`;
    case 'DATASET':
      return `report/${columns[2]}`;
    case 'LABELS':
      return 'report/Label';
    case 'ELEMENTS':
      return type === 'Query' ? `query/${columns[2]}` : `xmlport/${columns[4]} ${columns[3]}`;
    default:
      return undefined;
  }
}

/** Names that may still be written here (F-CMP-5), and triggers (F-CMP-7). `XMLport` triggers carry their direction (FMT-033). */
export function propertyNames({ element, present }: PropertyAt): {
  properties: PlatformProperty[];
  triggers: { name: string; trigger?: PlatformTrigger }[];
} {
  const e = elements.get(fold(element))!;
  const free = (n: string) => !present.has(fold(n));
  return {
    properties: e.properties.filter(free).map((n) => ({ ...platformProperty(n, element), name: n })),
    triggers: (e.triggers ?? []).filter(free).map((name) => ({ name, trigger: triggerOf(name, element) })),
  };
}
export const triggerOf = (name: string, element: string) =>
  platformTrigger(name.slice(name.lastIndexOf(':') + 1), element.startsWith('field/'));

/** What could stand at the cursor inside a value, and the part of the text that it replaces. */
export interface ValueOffer {
  start: number;
  end: number;
  typed: string;
  values: string[];
  /** Words such as `CONST` and `WHERE`; they replace letters only, not the name that may also begin further left. */ words: string[];
  wordStart: number;
  wordEnd: number;
  fields?: ObjectDeclaration;
  records?: string[] /** Objects of these types, written in this way. */;
  objects?: { types: string[]; as: 'joined' | 'spaced' | 'number' | 'name' | 'permission' };
  unseen?: true;
}
const FORMULAS = ['Sum', 'Average', 'Exist', 'Count', 'Min', 'Max', 'Lookup'];
const RUNS = ['Page', 'Report', 'Codeunit', 'XMLport', 'Query'];
/** Behind these a name can begin, and it may also hold most of them itself (PRP-002, PRP-006). */
const LIMITS = /[=,(.):]|\b(?:ELSE|WHERE)\s/g;
/** So many places are tried, from the cursor back. */
const TRIES = 8;

export function valueOffer(
  doc: CalDocument,
  offset: number,
  at: PropertyAt & { is: 'value' },
  workspace: Workspace,
  declared: ObjectDeclaration,
): ValueOffer | undefined {
  const { property, element } = at;
  const from = at.start + /^[ \t]*\[?/.exec(doc.text.slice(at.start, offset))![0].length;
  const before = doc.text.slice(from, offset);
  const kind = valueKind(property);
  const none = { words: [], wordStart: offset, wordEnd: offset };
  const behind = (pattern: RegExp) => offset + pattern.exec(doc.text.slice(offset, offset + 200))![0].length;
  const whole = { start: from, end: behind(/^[^;}\]\r\n]*?(?=[ \t]*(?:[;}\]\r\n]|$))/), typed: before, ...none };
  if (kind === 'object') {
    return /[\r\n]/.test(before)
      ? undefined
      : {
          ...whole,
          values: [],
          objects:
            fold(property) === 'runobject'
              ? { types: RUNS, as: 'spaced' }
              : fold(property) === 'tableno'
                ? { types: ['Table'], as: 'number' }
                : { types: [/page|form/i.test(property) ? 'Page' : 'Table'], as: 'joined' },
        };
  }
  if (kind === 'permissions') {
    // `TableData 18=rm`, one after the other
    const one = /(?:^|,)\s*([^,=]*)$/.exec(before);
    return one
      ? {
          start: offset - one[1].length,
          end: behind(/^[^,;=}\r\n]*/),
          typed: one[1],
          values: [],
          ...none,
          objects: { types: ['Table'], as: 'permission' },
        }
      : undefined;
  }
  // On controls it may be any expression, and those are the business of `completion`.
  if (kind === 'expression' && element.startsWith('page/')) {
    return undefined;
  }
  const values = valuesOf(property, element);
  if (values.length) {
    return /[\r\n(]/.test(before) ? undefined : { ...whole, values };
  }
  if (!NAMES.has(kind) && !namesField(property)) {
    return undefined;
  }

  const depth = depthOf(before);
  const letters = /[A-Za-z]*$/.exec(before)![0];
  const word = {
    words: wordsAt(kind, before.slice(0, before.length - letters.length), depth),
    wordStart: offset - letters.length,
    wordEnd: behind(/^[A-Za-z]*/),
  };
  if (kind === 'view' && /\bORDER\s*\($/i.test(before.slice(0, before.length - letters.length))) {
    return { start: word.wordStart, end: word.wordEnd, typed: letters, values: ['Ascending', 'Descending'], ...word };
  }
  const starts = [0, ...[...before.matchAll(LIMITS)].map((m) => m.index + m[0].length)]
    .map((i) => i + /^[\s"]*/.exec(before.slice(i))![0].length)
    .reverse()
    .slice(0, TRIES);
  // Right of `=` stands one of these words, never a bare name (PRP-010); only queries name a data item there.
  if (word.words[0] === 'FIELD' && !element.startsWith('query/')) {
    return { start: word.wordStart, end: word.wordEnd, typed: letters, values: [], ...word };
  }
  const attempt = reduced(doc, at, workspace, declared);
  // In an open filter stand its members, and no name that begins further left goes on in it.
  const constant = ['FILTER', 'CONST'].find((w) => inside(before, w));
  for (const start of new Set(starts)) {
    if (constant && !inside(before.slice(0, start), constant)) {
      continue;
    }
    // Right of `=` a name stands in queries only (PRP-010).
    if (
      !element.startsWith('query/') &&
      /=[\s"]*$/.test(before.slice(0, start)) &&
      !inside(before.slice(0, start), 'FILTER')
    ) {
      continue;
    }
    if (depthOf(before.slice(start)) < 0 || /[\r\n]/.test(before.slice(start))) {
      continue; // closed already, or finished on a line above
    }
    // The parser says whether a name begins here; what is still missing behind it is added.
    const quote = before[start - 1] === '"';
    const begin = quote ? start - 1 : start;
    const head = before.slice(0, begin);
    const open = depthOf(head);
    const close = ')'.repeat(Math.max(0, open));
    // Without its comparison and a table behind it, a condition reads as a table itself.
    const condition =
      kind === 'relation' && open === 1 && /\bIF\s*\((?:[^()]|\([^()]*\))*$/i.test(head) ? [`=CONST(1)${close} x`] : [];
    for (const tail of [
      ...condition,
      ...(kind === 'sourceField' && !head.includes('::') ? ['::x'] : []),
      close,
      `=CONST(1)${close}`,
      `=CONST(1)${close} x`,
    ]) {
      const offer = attempt(head, tail);
      if (!offer) {
        continue;
      }
      let from_ = from + begin;
      let end = attempt.nameEnd(from_, offset);
      if (offer.options) {
        // a member may hold the signs at which names are looked for
        const first = attempt.textStart(from_);
        const found = member(
          doc.text.slice(first, Math.max(end, attempt.nameEnd(first, offset))),
          offset - first,
          offer.options,
          inside(before.slice(0, first - from), 'FILTER'),
        );
        from_ = first + found.start;
        end = first + found.end;
      }
      return {
        start: from_,
        end,
        typed: doc.text.slice(from_ + (quote ? 1 : 0), offset),
        values: offer.options ?? [],
        ...word,
        fields: offer.fields,
        unseen: offer.unseen,
        records: offer.records && attempt.records(),
        objects: offer.objects ? { types: [offer.objects], as: 'name' } : undefined,
      };
    }
  }
  return word.words.length
    ? { start: word.wordStart, end: word.wordEnd, typed: letters, values: [], ...word }
    : undefined;
}
const depthOf = (s: string) => {
  let n = 0;
  for (const c of s) {
    if (c === '(') {
      n++;
    } else if (c === ')') {
      n--;
    }
  }
  return n;
};
/** The words that can follow what stands before them. */
function wordsAt(kind: string, before: string, depth: number): string[] {
  const text = before.trimEnd();
  const blank = text.length < before.length;
  if (kind === 'formula' && (!text || text === '-')) {
    return FORMULAS;
  }
  if (/=$/.test(text) && depth <= 2 && !inside(text, 'FILTER')) {
    return ['FIELD', 'CONST', 'FILTER'];
  }
  if (kind === 'view' && !depth) {
    return ['SORTING', 'ORDER', 'WHERE']
      .slice(/\bWHERE\s*\(/i.test(text) ? 3 : /\bORDER\s*\(/i.test(text) ? 2 : /\bSORTING\s*\(/i.test(text) ? 1 : 0)
      .filter((w) => w !== 'ORDER' || !!text);
  }
  if (kind === 'formula') {
    return depth === 1 && blank && !/[(=,.]$/.test(text) && !/\bWHERE\s*\(/i.test(text) ? ['WHERE'] : [];
  }
  if (kind !== 'relation' || depth) {
    return [];
  }
  const branch = text
    .slice(Math.max(0, text.search(/\bELSE\b(?![\s\S]*\bELSE\b)/i)))
    .replace(/^ELSE\b\s*/i, '')
    .replace(/^IF\s*\((?:[^()]|\([^()]*\))*\)\s*/i, '');
  if (!branch) {
    return /\)$/.test(text) ? [] : ['IF'];
  }
  return blank && !/[.,]$/.test(text)
    ? [...(/\bWHERE\s*\(/i.test(branch) ? [] : ['WHERE']), ...(/^IF\s*\(/i.test(text) ? ['ELSE'] : [])]
    : [];
}
/** Up to a parenthesis that was opened before: of something unfinished, the parser takes the end of what is around it too. */
function balanced(s: string) {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '(') {
      n++;
    } else if (s[i] === ')' && --n < 0) {
      return s.slice(0, i);
    }
  }
  return s;
}
/** Is the last `FILTER(` still open? Members and groups in it have parentheses of their own, and a name may hold the word itself. */
const inside = (text: string, word: string) => {
  const at = [...text.matchAll(new RegExp(`(?:=|\\b(?:FIELD|UPPERLIMIT)\\s*\\()\\s*(?=${word}\\s*\\()`, 'gi'))].at(-1);
  return !!at && depthOf(text.slice(at.index + at[0].length)) > 0;
};
/**
 * The member of an option around `cursor`, in `CONST(…)` or as one of `several` in `FILTER(…)` (PRP-055). Members hold any sign, so a
 * known one is taken as a whole, the longest first; signs count only where none stands.
 */
function member(text: string, cursor: number, options: string[], several: boolean): { start: number; end: number } {
  const names = options
    .map((o) => fold(o.trim()))
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  const folded = fold(text);
  const lower = folded.length === text.length ? folded : text;
  const fits = (at: number) =>
    names.find((n) => lower.startsWith(n, at) && /^\s*(?:$|\.\.|[|<>=()&])/.test(text.slice(at + n.length)));
  if (!several) {
    const n = fits(0);
    return { start: 0, end: n && n.length >= cursor ? n.length : Math.max(cursor, balanced(text).trimEnd().length) };
  }
  for (let at = 0; ; ) {
    const known = fits(at);
    let end = at + (known?.length ?? 0);
    if (!known) {
      const sign = /^(?:\.\.|[|<>=()&\s])/.exec(text.slice(at));
      if (at >= cursor && (sign || at >= text.length)) {
        return { start: cursor, end: cursor };
      }
      const half = at < cursor && names.some((n) => n.startsWith(lower.slice(at, cursor)));
      if (sign && !half) {
        at += sign[0].length;
        continue;
      }
      const from = half ? cursor : at;
      const next = text.slice(from).search(half ? /\.\.|[|<>=&]/ : /\.\.|[|<>=()&]/);
      const piece = next < 0 ? text.slice(at) : text.slice(at, from + next);
      end = at + (half ? balanced(piece) : piece).trimEnd().length;
      if (half) {
        end = Math.max(end, cursor);
      }
    }
    if (end >= cursor) {
      return { start: at, end };
    }
    at = end;
  }
}
const NAMES = new Set(['fields', 'formula', 'relation', 'view', 'filters', 'link', 'sourceField', 'element']);

/** Properties that say which record something belongs to, and those of entries that are a record or a page themselves. */
const KEPT = new Set([
  'sourcetable',
  'sourcetabletemporary',
  'temporary',
  'dataitemtable',
  'dataitemlinkreference',
  'datasource',
  'linktable',
  'pagepartid',
  'providerid',
  'runobject',
  'name',
  'variablename',
  'methodtype',
  'method',
]);
const RECORDS = new Set(['dataitemtable', 'sourcetable', 'pagepartid']);

/** The object with only what KEPT names, in two halves: before the value of `place`, and behind it. */
function skeleton(doc: CalDocument, object: Placed, place: Placed): [string, string] {
  let out = `${doc.slice([...childrenOf(object)].find((p) => p.node.kind === K.ObjectHeader)!).trimEnd()}\r\n{\r\n`;
  let before = '';
  const holds = (p: Placed) => p.start <= place.start && p.start + p.node.width >= place.start + place.node.width;
  const nameOf = (p: Placed) => {
    for (const c of childrenOf(p)) {
      return doc.slice(c);
    }
    return '';
  };
  function property(p: Placed, name: string) {
    if (p.start === place.start) {
      before = `${out}${name}=`;
      out = ';\r\n';
    } else if (holds(p)) {
      out += `${name}=`;
      for (const c of childrenOf(p)) {
        if (c.node.kind === K.ActionList) {
          section(c);
        }
      }
      out += ';\r\n';
    } else if (KEPT.has(fold(name))) {
      out += `${doc.slice(p).replace(/;\s*$/, '')};\r\n`;
    }
  }
  function entry(e: Placed, /** Text elements are parents too. */ always: boolean) {
    const all = [...childrenOf(e)].filter((p) => p.node.kind === K.Property).map((p) => ({ p, name: nameOf(p) }));
    if (!always && !holds(e) && !all.some((a) => RECORDS.has(fold(a.name)))) {
      return;
    }
    if (!all.length) {
      out += `${doc.slice(e)}\r\n`;
      return;
    }
    out += doc.text.slice(e.start, all[0].p.start);
    for (const a of all) {
      property(a.p, a.name);
    }
    out += ' }\r\n';
  }
  function section(s: Placed) {
    if (/^(?:CODE|RDLDATA|WORDLAYOUT|OBJECT-PROPERTIES)$/.test(sectionName(doc, s))) {
      return;
    }
    const elements = sectionName(doc, s) === 'ELEMENTS';
    let inside = false;
    for (const c of childrenOf(s)) {
      if (c.node.kind === K.LBrace) {
        out += `${doc.text.slice(s.start, c.start)}{\r\n`;
        inside = true;
      } else if (!inside) {
      } else if (c.node.kind === K.Property) {
        property(c, nameOf(c));
      } else if (c.node.kind === K.Entry) {
        entry(c, elements);
      } else if (isSection(c)) {
        section(c);
      }
    }
    if (inside) {
      out += '}\r\n';
    }
  }
  for (const s of childrenOf(object)) {
    if (s.node.kind === K.Section) {
      section(s);
    }
  }
  return [before, `${out}}\r\n`];
}
/** Reads a value in that small copy, so that the same functions as everywhere say what a name could be (Q-COR-5). */
function reduced(
  doc: CalDocument,
  { place, object, start }: PropertyAt & { is: 'value' },
  workspace: Workspace,
  declared: ObjectDeclaration,
) {
  const table = declared.type === 'Table';
  const [prefix, suffix] = skeleton(doc, object, place);
  let records: string[] = [];
  const attempt = (head: string, tail: string): Wanted['offer'] => {
    const wanted: Wanted = { at: prefix.length + head.length };
    const copy = new CalDocument(`${prefix}${head}x${tail}${suffix}`);
    const place = [...childrenOf({ node: copy.root, start: 0 })].find((p) => p.node.kind === K.ObjectDecl);
    if (!place) {
      return undefined;
    }
    const all = units(copy, place, table ? declared : declarations(copy)[0], workspace);
    for (const u of [
      ...all.units,
      ...all.routines
        .filter((r) => r.place.start <= wanted.at && r.place.start + r.place.node.width > wanted.at)
        .flatMap((r) => r.read().units),
    ]) {
      if (!('sides' in u) || u.place.start > wanted.at || u.place.start + u.place.node.width <= wanted.at) {
        continue;
      }
      valueBindings(workspace, copy.text, u.place, u.property, u.sides, wanted);
      records = [...u.sides.records.values()].map((v) => v.name);
    }
    return wanted.offer;
  };
  // The value as it stands, but always with its semicolon: without one, brackets are read as part of names.
  let whole: { copy: CalDocument; shift: number } | undefined;
  const leafAt = (at: number) => {
    if (!whole) {
      const written = doc.text
        .slice(start, place.start + place.node.width)
        .trimEnd()
        .replace(/;$/, '');
      whole = { copy: new CalDocument(`${prefix}${written}${suffix}`), shift: prefix.length - start };
    }
    const { copy, shift } = whole;
    const path = pathTo(copy, at + shift + 1);
    const leaf = path[path.length - 1];
    const text = copy.slice(leaf);
    return leaf.node.children || isTrivia(leaf.node.kind) || /^[=,;:.(){}[\]]$/.test(text)
      ? undefined
      : { kind: leaf.node.kind, start: leaf.start - shift, text };
  };
  return Object.assign(attempt, {
    records: () => records,
    /** Where the text begins in which `at` lies: the signs in a filter end no text. */
    textStart: (at: number) => {
      const leaf = leafAt(at);
      return leaf?.kind === K.Text && leaf.start < at ? leaf.start : at;
    },
    /** Where the name ends that begins at `at`: names hold blanks, dots and parentheses, so only the parser knows. */
    nameEnd: (at: number, cursor: number) => {
      const leaf = leafAt(at);
      const written = leaf?.start === at ? balanced(leaf.text).trimEnd() : '';
      const end = at + written.length;
      const closed = !written.startsWith('"') || (written.length > 1 && written.endsWith('"'));
      return written && end >= cursor && closed && !/[\r\n]/.test(written)
        ? end
        : cursor + /^[\p{L}\p{N}_]*/u.exec(doc.text.slice(cursor, cursor + 200))![0].length;
    },
  });
}

/** Attributes of functions (DCL-030 and the table before it), in our own words. */
const ATTRIBUTES: Record<string, string> = {
  external: 'Extensions written in AL may call this function.',
  internal: 'Extensions may not call this function.',
  tryfunction:
    'Catches errors: if its result is used, an error gives `FALSE` instead of stopping the code. The Boolean result is not declared.',
  integration:
    'Publishes an integration event. Arguments: may subscribers see the publisher (`IncludeSender`), and its global variables (`GlobalVarAccess`)? `TRUE` or `FALSE`.',
  business:
    'Publishes a business event. The argument says whether subscribers see the publisher (`IncludeSender`): `TRUE` or `FALSE`.',
  eventsubscriber:
    'Runs when an event is raised. Arguments: type and number of the publisher, event, element (a field or an action), and what happens without a licence and without a permission: `Skip` or `Error`.',
  test: 'A test. It runs when its codeunit is run.',
  handlerfunctions:
    'Functions of this codeunit that answer messages, pages and requests while the test runs. Each of them must be called.',
  transactionmodel: 'How this test treats the changes that it makes in the database.',
  testpermissions: 'With which permissions this test runs.',
};
const attributeText = (name: string) =>
  ATTRIBUTES[fold(name)] ??
  (/Handler$/i.test(name)
    ? 'Answers for the user while a test runs. A test names it in `HandlerFunctions`.'
    : undefined);

/** A name that says something about its object or function, and is no name of the code: a property, a trigger, an attribute (F-HOV-6). */
export type Labelled = { start: number; end: number; name: string } & (
  | { is: 'property'; property: PlatformProperty; values: string[]; element: string }
  | { is: 'trigger'; trigger: PlatformTrigger }
  | { is: 'attribute'; text: string }
);
export function labelAt(doc: CalDocument, offset: number): Labelled | undefined {
  const path = pathTo(doc, offset + 1);
  const attribute = path.findLast((p) => p.node.kind === K.Attribute);
  if (attribute) {
    const place = [...childrenOf(attribute)].find((p) => p.node.kind === K.Ident);
    const name = place && doc.slice(place);
    const text = name && attributeText(name);
    return place && name && text && offset >= place.start && offset < place.start + place.node.width
      ? { is: 'attribute', name, text, start: place.start, end: place.start + place.node.width }
      : undefined;
  }
  const at = propertyAt(doc, offset + 1);
  if (at?.is !== 'name' || doc.text.slice(at.end, at.end + 1) !== '=') {
    return undefined;
  }
  const { start, end, element } = at;
  const name = doc.text.slice(start, end);
  const property = platformProperty(name, element);
  if (property) {
    return { is: 'property', name, property, values: valuesOf(name, element), element, start, end };
  }
  const trigger = triggerOf(name, element);
  return trigger && { is: 'trigger', name, trigger, start, end };
}
/** Where the line of a place begins, in columns: triggers stand under their own name (FMT-030). */
export const columnOf = (doc: CalDocument, offset: number) =>
  offset - Math.max(doc.text.lastIndexOf('\n', offset - 1), doc.text.lastIndexOf('\r', offset - 1)) - 1;
