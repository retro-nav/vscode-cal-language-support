import { unquoted } from './declarations.ts';
import { fold } from './platform.ts';

/** A type as far as names depend on it. `kind` is written as in the catalog: `Record`, `Codeunit`, `Text` … */
export interface Type {
  kind: string;
  /** The table or object, by number; a listing has the name instead. */
  id?: number;
  object?: string;
  options?: string[];
  array?: boolean;
  temporary?: boolean;
}
export const UNKNOWN: Type = { kind: '' };

/** Types that name an object. Numbers behind other types are lengths (OBJ-082). */
export const OBJECT_KINDS: Record<string, string | undefined> = {
  __proto__: null!,
  record: 'Table',
  codeunit: 'Codeunit',
  page: 'Page',
  testpage: 'Page',
  report: 'Report',
  testrequestpage: 'Report',
  query: 'Query',
  xmlport: 'XMLport',
};
const KINDS: Record<string, string | undefined> = {
  __proto__: null!, // any word can be typed, `constructor` too
  record: 'Record',
  codeunit: 'Codeunit',
  page: 'Page',
  testpage: 'TestPage',
  report: 'Report',
  testrequestpage: 'TestRequestPage',
  query: 'Query',
  xmlport: 'XMLport',
  recordref: 'RecordRef',
  fieldref: 'FieldRef',
  keyref: 'KeyRef',
  recordid: 'RecordID',
  bigtext: 'BigText',
  instream: 'InStream',
  outstream: 'OutStream',
  dotnet: 'DotNet',
  blob: 'BLOB',
};
const known = new Map<string, Type>();

/** Reads a type as it is written in a declaration (TYP-010 to TYP-020) or in the column of a field (TYP-011). */
export function typeOf(written: string, options = ''): Type {
  const key = options ? `${written}\n${options}` : written;
  let type = known.get(key);
  if (!type) {
    if (known.size > 50_000) {
      known.clear(); // half-typed types would stay for ever
    }
    known.set(key, (type = read(written, options)));
  }
  return type;
}
function read(written: string, options: string): Type {
  let rest = written.trim();
  const type: Type = { kind: '' };
  const array = /^ARRAY\s*\[[^\]]*\]\s*OF\s+/i.exec(rest);
  if (array) {
    type.array = true;
    rest = rest.slice(array[0].length);
  }
  const temporary = /^TEMPORARY\s+/i.exec(rest);
  if (temporary) {
    type.temporary = true;
    rest = rest.slice(temporary[0].length);
  }
  if (rest.startsWith("'")) {
    type.kind = 'Option';
    type.options = members(rest.replace(/^'|'$/g, '').replace(/''/g, "'"));
    return type;
  }
  const word = /^[A-Za-z]+/.exec(rest)?.[0] ?? '';
  type.kind = KINDS[fold(word)] ?? word;
  if (type.kind === 'Option' && options) {
    type.options = members(options); // without a list nothing is known of its members
  }
  if (OBJECT_KINDS[fold(word)]) {
    const which = rest.slice(word.length).trim();
    const id = /^\d+/.exec(which);
    if (id) {
      type.id = Number(id[0]);
    } else if (which) {
      type.object = unquoted(which);
    }
  }
  return type;
}
/** Every comma counts, and blanks are names (PRP-054). */
export function members(list: string): string[] {
  const found: string[] = [];
  let end = list.length;
  let quoted = false;
  // From the end, so that a quote without a partner spoils only what stands before it.
  for (let i = list.length - 1; i >= -1; i--) {
    const c = i < 0 ? 44 : list.charCodeAt(i);
    if (c === 34) {
      quoted = !quoted;
    } else if (c === 44 && (!quoted || i < 0)) {
      const m = list.slice(i + 1, end);
      found.push(unquoted(m.trim()) || m);
      end = i;
    }
  }
  return found.reverse();
}
