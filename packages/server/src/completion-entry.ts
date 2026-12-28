import {
  type CompletionItem,
  CompletionItemKind,
  CompletionItemTag,
  InsertTextFormat,
  InsertTextMode,
  type Range,
} from 'vscode-languageserver/node';
import {
  type Binding,
  type Bound,
  type Edit,
  type Meaning,
  type ObjectDeclaration,
  type PlatformProperty,
  UNKNOWN,
  type Variable,
  asWrittenInCode,
} from '@cal/core';

/** One line of the list, and what is behind it. */
export interface Entry {
  name: string;
  bound?: Bound;
  object?: ObjectDeclaration;
  /** What is written instead of the name. */
  insert?: string;
  /** What is compared with the typed letters instead of the name. */
  filter?: string;
  description?: string;
  detail?: string;
  snippet?: boolean;
  /** Another change that comes with it. */
  also?: Edit;
  /** The next list is wanted at once. */
  next?: boolean;
  /** Another part of the text than the rest of the list replaces. */
  at?: { start: number; end: number };
  kind?: CompletionItemKind;
  /** For the text beside the list. */
  property?: PlatformProperty;
  element?: string;
}
export interface EntryList {
  list: Entry[];
  /** Another list is wanted when more is typed. */
  more: boolean;
}
/** What an item needs to know besides its entry. */
export interface ItemContext {
  /** Its place in the list. */
  order: number;
  /** A quote was typed before the name. */
  quoted: boolean;
  range: Range;
  /** Comes back with the item when the editor wants the text beside it. */
  data: unknown;
}

const KINDS: Partial<Record<Meaning['is'], CompletionItemKind>> = {
  variable: CompletionItemKind.Variable,
  field: CompletionItemKind.Field,
  function: CompletionItemKind.Function,
  'platform function': CompletionItemKind.Method,
  option: CompletionItemKind.EnumMember,
  column: CompletionItemKind.Field,
  control: CompletionItemKind.Property,
  word: CompletionItemKind.Keyword,
};
const SCOPES: Record<Variable['scope'], string> = {
  local: 'local',
  parameter: 'parameter',
  'return value': 'return value',
  global: 'global',
  'data item': 'data item',
  element: 'element',
  system: 'platform',
};

export function completionItem(entry: Entry, { order, quoted, range, data }: ItemContext): CompletionItem {
  const { name, bound, filter, snippet, kind } = entry;
  const written = textOf(entry);
  const isObsolete = bound?.meaning.is === 'field' && bound.meaning.field.obsolete;
  return {
    label: name.trim() ? name : '" "',
    kind: kind ?? kindOf(entry),
    data,
    labelDetails: {
      detail: entry.detail ?? (bound && typeDetail(bound)),
      description: entry.description ?? descriptionOf(entry),
    },
    // The editor compares with what is typed, and that begins with the quote.
    filterText: filter ?? (quoted ? `"${name}"` : name),
    sortText: String(order).padStart(5, '0'),
    textEdit: { range, newText: quoted && !written.startsWith('"') ? `"${written}"` : written },
    ...(isObsolete && { tags: [CompletionItemTag.Deprecated] }),
    ...(snippet && {
      insertTextFormat: InsertTextFormat.Snippet,
      ...(kind && { insertTextMode: InsertTextMode.asIs }),
    }),
    ...(entry.next && { command: { title: '', command: 'editor.action.triggerSuggest' } }),
  };
}

function descriptionOf({ object, bound }: Entry): string | undefined {
  if (object) {
    return `${object.type} ${object.id}`;
  }
  return bound && origin(bound);
}

function textOf({ name, bound, object, insert }: Entry): string {
  if (insert !== undefined) {
    return insert;
  }
  if ((!bound && !object) || (bound && isLoopBreak(bound))) {
    return name;
  }
  return asWrittenInCode(name.trim() ? name.trim() : name);
}

/** `BREAK` leaves a loop without quotes; the method of the debugger needs them (LEX-012). */
const isLoopBreak = ({ meaning }: Bound) =>
  meaning.is === 'platform function' &&
  meaning.function.name === 'BREAK' &&
  !meaning.function.owners.includes('DEBUGGER');

function kindOf({ snippet, object, bound }: Entry): CompletionItemKind | undefined {
  if (snippet) {
    return CompletionItemKind.Snippet;
  }
  if (object) {
    return CompletionItemKind.Module;
  }
  return bound ? KINDS[bound.meaning.is] : CompletionItemKind.Keyword;
}

/** Where a name comes from, in a few words (F-CMP-3). */
function origin({ meaning, reason }: Bound): string {
  const through = reason === 'with' ? ' (WITH)' : '';
  switch (meaning.is) {
    case 'variable':
      return SCOPES[meaning.variable.scope];
    case 'field':
      return meaning.table.name + through;
    case 'function':
      return meaning.object.name + through;
    case 'platform function':
      return `platform${through}`;
    case 'option':
      return `${meaning.ordinal}`;
    case 'column':
      return meaning.object?.name ?? 'column';
    case 'control':
      return 'control';
    default:
      return '';
  }
}

/** What follows the name in the list. */
function typeDetail({ meaning, type }: Bound): string | undefined {
  switch (meaning.is) {
    case 'variable':
      return meaning.variable.constant ? ' : TextConst' : ` : ${meaning.variable.written ?? type.kind}`;
    case 'field':
      return ` : ${meaning.field.type.trim()}`;
    case 'function':
      return `(${meaning.function.parameters.map((parameter) => parameter.name).join(';')})`;
    default:
      return undefined;
  }
}

/** An entry as a name in the text, for the words of a hover. */
export function asBinding({ bound, object }: Entry): Binding | undefined {
  if (object) {
    return {
      meaning: { is: 'object', type: object.type, object, name: object.name, id: object.id },
      reason: 'member',
      type: UNKNOWN,
      start: 0,
      end: 0,
    };
  }
  return bound && { ...bound, start: 0, end: 0 };
}
