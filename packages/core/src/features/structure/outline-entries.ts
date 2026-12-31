import { DEVELOPMENT_LANGUAGE } from '../../declarations/text-constants.ts';
import { type CalDocument, type Placed, childrenOf } from '../../document/document.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import { childrenOfKind, firstOfKind } from '../../document/place-queries.ts';

const LONGEST_DETAIL = 60;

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

/** How one entry of a section is shown: a field, a control, a data item … */
export interface EntryDescription {
  kind: OutlineKind;
  name: string;
  detail: string;
  /** The column that is marked when somebody goes there. */
  nameColumn?: Placed;
  /** How deep it is nested (FMT-042); not a number where the column holds none. */
  indent: number;
}

export function describeEntry(doc: CalDocument, entry: Placed, section: string, objectType: string): EntryDescription {
  const columns = columnsOf(entry);
  const text = (index: number) => (columns[index] ? doc.slice(columns[index]) : '');
  const property = (...names: string[]) => firstProperty(doc, entry, names);
  const flat = (kind: OutlineKind, name: string, detail: string, column: number): EntryDescription => ({
    kind,
    name,
    detail,
    nameColumn: columns[column],
    indent: 0,
  });
  const nested = (kind: OutlineKind, name: string, detail: string, column: number): EntryDescription => ({
    ...flat(kind, name, detail, column),
    indent: Number(text(1)),
  });
  const dataItemOrColumn = (nameProperties: string[]) =>
    nested(
      text(2) === 'DataItem' ? 'dataItem' : 'column',
      text(3) || property(...nameProperties),
      text(2),
      text(3) ? 3 : 2,
    );

  switch (section) {
    case 'FIELDS':
      return flat('field', text(2), `${text(0)} ${text(3)}`, 2);
    case 'KEYS':
      return flat('key', text(1).replace(/\s+/g, ' '), '', 1);
    case 'FIELDGROUPS':
      return flat('group', text(1), text(2), 1);
    case 'LABELS':
      return flat('label', text(1), '', 1);
    case 'MENUNODES':
      return flat('menu', property('captionml', 'name') || text(0), text(0), 0);
    case 'DATASET':
      return dataItemOrColumn(['dataitemtable', 'sourceexpr']);
    case 'ELEMENTS':
      return objectType === 'query'
        ? dataItemOrColumn(['dataitemtable', 'datasource'])
        : nested('element', text(2), `${text(3)} ${text(4)}`, 2);
    default: {
      const name = property(...CONTROL_NAMES) || text(2);
      return nested(section === 'ACTIONS' ? 'action' : 'control', name, text(2), 2);
    }
  }
}

/** What tells controls and actions apart, the best first. */
const CONTROL_NAMES = ['name', 'captionml', 'sourceexpr', 'pagepartid', 'actioncontainertype', 'containertype'];

function columnsOf(entry: Placed): Placed[] {
  const columns: Placed[] = [];
  let last: Placed | undefined;
  for (const child of childrenOf(entry)) {
    const { kind } = child.node;
    if (kind === SyntaxKind.Property) {
      break;
    }
    if (kind === SyntaxKind.Column || kind === SyntaxKind.FieldList || kind === SyntaxKind.Missing) {
      last = child;
    } else if (last && (kind === SyntaxKind.Semicolon || kind === SyntaxKind.RBrace)) {
      columns.push(last);
      last = undefined;
    }
  }
  // The ';' of the last one may be missing.
  return last ? [...columns, last] : columns;
}

function firstProperty(doc: CalDocument, entry: Placed, names: string[]): string {
  const properties = childrenOfKind(entry, SyntaxKind.Property);
  for (const name of names) {
    const property = properties.find((place) => {
      const [written] = childrenOf(place);
      return doc.slice(written).toLowerCase() === name;
    });
    const value = property && propertyText(doc, property);
    if (value) {
      return value;
    }
  }
  return '';
}

function propertyText(doc: CalDocument, property: Placed): string {
  const [, , ...value] = childrenOf(property);
  const languages = value.find((part) => part.node.kind === SyntaxKind.LanguageList);
  if (languages) {
    return caption(doc, languages);
  }
  const written = value.filter((part) => part.node.kind !== SyntaxKind.Semicolon).map((part) => doc.slice(part));
  return onOneLine(written.join('')).trim().slice(0, LONGEST_DETAIL);
}

/** The text in the development language, or else the first (DCL-010, DCL-011). */
function caption(doc: CalDocument, languages: Placed): string {
  let first = '';
  for (const language of childrenOf(languages)) {
    const text = firstOfKind(language, SyntaxKind.Text);
    if (!text) {
      continue;
    }
    const plain = onOneLine(withoutQuotes(doc.slice(text).trim())).slice(0, LONGEST_DETAIL);
    const code = firstOfKind(language, SyntaxKind.LangCode);
    if (code && doc.slice(code) === DEVELOPMENT_LANGUAGE) {
      return plain;
    }
    first ||= plain;
  }
  return first;
}

const onOneLine = (text: string) => text.replace(/\s+/g, ' ');
const withoutQuotes = (text: string) => (/^".*"$/s.test(text) ? text.slice(1, -1).replace(/""/g, '"') : text);
