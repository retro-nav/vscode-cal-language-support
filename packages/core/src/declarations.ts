import { type CalDocument, type Placed, childrenOf } from './document.ts';
import { derived } from './green.ts';
import { K, isTrivia } from './kinds.ts';

/** What one object tells the others (OBJ-080). `at` is where the name stands: an offset, or for `packed` ones line and column. Types are kept as they are written, and read when somebody asks. */
export interface ObjectDeclaration {
  type: string;
  id: number;
  name: string;
  at: number;
  packed?: boolean;
  /** The table behind the implicit record: `SourceTable`, `TableNo`; 0 if there is none (OBJ-001, OBJ-002). */
  table: number;
  fields: FieldDeclaration[];
  functions: FunctionDeclaration[];
  /** The columns of a query (OBJ-050). */
  columns: ColumnDeclaration[];
  /** `Pending` or `Removed` (OBJ-014). */ obsolete?: string;
}
export interface FieldDeclaration {
  id: number;
  name: string;
  at: number;
  type: string;
  class: string;
  options: string;
  caption: string /** `CalcFormula` and `TableRelation`, as they are written. */;
  formula?: string;
  relation?: string;
  /** `Pending` or `Removed` (OBJ-014). */ obsolete?: string /** Its caption is made while the program runs (PRP-052). */;
  captionClass?: boolean;
}
export interface FunctionDeclaration {
  name: string;
  at: number;
  local: boolean;
  parameters: ParameterDeclaration[];
  returns: string;
  /** The names of its attributes. */ attributes?: string[];
  publishes?: { kind: 'Integration' | 'Business'; sender: boolean; globals: boolean };
  subscribes?: Subscription;
}
/** The publisher that a subscriber names (DCL-041): everything as it is written. */
export interface Subscription {
  type: string;
  object: string;
  event: string;
  element: string;
}
export interface ParameterDeclaration {
  name: string;
  byReference: boolean;
  type: string;
}
export interface ColumnDeclaration {
  name: string;
  at: number;
}

const COLUMNS = 4096;
/** Line and column in one number, so that a place can be shown without the text it is in. */
export function pack(
  objects: ObjectDeclaration[],
  lines: { position(offset: number): { line: number; character: number } },
  firstLine = 0,
) {
  const move = (x: { at: number }) => {
    const p = lines.position(x.at);
    x.at = (firstLine + p.line) * COLUMNS + Math.min(p.character, COLUMNS - 1);
  };
  for (const o of objects) {
    move(o);
    o.packed = true;
    for (const list of [o.fields, o.functions, o.columns]) {
      for (const x of list) {
        move(x);
      }
    }
  }
  return objects;
}
/** The same places, so many lines further down. */
export function moveDown(objects: ObjectDeclaration[], lines: number) {
  if (lines) {
    for (const o of objects) {
      o.at += lines * COLUMNS;
      for (const list of [o.fields, o.functions, o.columns]) {
        for (const x of list) {
          x.at += lines * COLUMNS;
        }
      }
    }
  }
}
export const unpack = (at: number) => ({ line: Math.floor(at / COLUMNS), character: at % COLUMNS });

/** The same few thousand names and types come back in every file: each is kept once, and not as a piece of its file, which would keep the whole text alive. */
const MOST_NAMES = 500_000;
export class Names {
  private readonly known = new Map<string, string>();
  keep(s: string): string {
    const found = this.known.get(s);
    if (found !== undefined) {
      return found;
    }
    if (this.known.size > MOST_NAMES) {
      this.known.clear(); // every half-typed name would stay for ever
    }
    const own = JSON.parse(JSON.stringify(s)) as string;
    this.known.set(own, own);
    return own;
  }
}

/** The name that a query's column or data item gets from its field or table: `Sales (LCY)` gives `Sales_LCY` (OBJ-053). */
export const identifier = (name: string) => name.replace(/[^\p{L}\p{N}]+/gu, '_').replace(/_$/, '');

/** `"No."` and `No.` are the same name (LEX-002). */
export const unquoted = (s: string) =>
  s.charCodeAt(0) === 34 ? s.slice(1, s.endsWith('"') && s.length > 1 ? -1 : undefined) : s;

/** The name of an attribute and its arguments, by position; one that is empty has no text (DCL-030). */
export function attributeParts(
  doc: CalDocument,
  attribute: Placed,
): { name: string; arguments: { place: Placed; text: string }[] } {
  let name = '';
  const given: { place: Placed; text: string }[] = [];
  for (const p of childrenOf(attribute)) {
    if (p.node.kind === K.AttributeArgument) {
      given.push({ place: p, text: doc.slice(p).trim() });
    } else if (p.node.kind === K.Ident) {
      name ||= doc.slice(p);
    }
  }
  return { name, arguments: given };
}

/** For the documents in the editor: after a key nearly every name is known already. */
const shared = new Names();

export function declarations(doc: CalDocument, names = shared): ObjectDeclaration[] {
  const found: ObjectDeclaration[] = [];
  const text = (p: Placed) => names.keep(doc.slice(p));
  const name = (p: Placed) => names.keep(unquoted(doc.slice(p)));
  /** Types are written over several lines only by hand; one space is as good as many. */
  const type = (p: Placed) => names.keep(doc.slice(p).replace(/\s+/g, ' '));

  /** The same function or field gives the same declaration: after a key only one of thousands is read again. */
  function kept<T extends { at: number }>(place: Placed, read: (place: Placed) => T | undefined): T | undefined {
    let known = derived.get(place.node) as { found?: T; at: number } | undefined;
    if (!known) {
      const found = read(place);
      derived.set(place.node, (known = { found, at: found ? found.at - place.start : 0 }));
    }
    return known.found && { ...known.found, at: place.start + known.at };
  }
  function attribute(place: Placed, f: FunctionDeclaration) {
    const { name: called, arguments: given } = attributeParts(doc, place);
    const is = (n: number) => /^true$/i.test(given[n]?.text ?? '');
    (f.attributes ??= []).push(names.keep(called));
    if (/^(?:integration|business)$/i.test(called)) {
      f.publishes = { kind: /^i/i.test(called) ? 'Integration' : 'Business', sender: is(0), globals: is(1) };
    } else if (/^eventsubscriber$/i.test(called)) {
      const [type, object, event, element] = [0, 1, 2, 3].map((n) => names.keep(unquoted(given[n]?.text ?? '')));
      f.subscribes = { type, object, event, element };
    }
  }
  function readRoutine(place: Placed): FunctionDeclaration | undefined {
    const f: FunctionDeclaration = { name: '', at: -1, local: false, parameters: [], returns: '' };
    for (const p of childrenOf(place)) {
      switch (p.node.kind) {
        case K.Attribute:
          attribute(p, f);
          break;
        case K.Local:
          f.local = true;
          break;
        case K.Ident:
        case K.QuotedIdent:
          if (f.at < 0) {
            f.name = name(p);
            f.at = p.start;
          }
          break;
        case K.Parameters:
          for (const q of childrenOf(p)) {
            if (q.node.kind === K.Parameter) {
              const one: ParameterDeclaration = { name: '', byReference: false, type: '' };
              for (const c of childrenOf(q)) {
                if (c.node.kind === K.Var) {
                  one.byReference = true;
                } else if (c.node.kind === K.Ident || c.node.kind === K.QuotedIdent) {
                  one.name = name(c);
                } else if (c.node.kind === K.Type) {
                  one.type = type(c);
                }
              }
              f.parameters.push(one);
            }
          }
          break;
        case K.ReturnValue:
          for (const c of childrenOf(p)) {
            if (c.node.kind === K.Type) {
              f.returns = type(c);
            }
          }
          break;
        case K.VarSection:
        case K.Block:
        case K.Raw:
          return f.at < 0 ? undefined : f;
      }
    }
    return f.at < 0 ? undefined : f;
  }
  /** The positional columns of an entry (FMT-041), and its properties by name. */
  function entry(place: Placed) {
    const columns: (Placed | undefined)[] = [];
    const properties: [string, Placed][] = [];
    let last: Placed | undefined;
    for (const p of childrenOf(place)) {
      const { kind } = p.node;
      if (kind === K.Column) {
        last = p;
      } else if (kind === K.Semicolon || kind === K.RBrace) {
        columns.push(last);
        last = undefined;
      } else if (kind === K.Property) {
        const [n, , ...value] = childrenOf(p);
        const v = value.find((c) => !isTrivia(c.node.kind) && c.node.kind !== K.LBracket);
        if (v) {
          properties.push([doc.slice(n), v]);
        }
      }
    }
    if (last) {
      columns.push(last);
    }
    return { columns, property: (wanted: string) => properties.find(([n]) => n === wanted)?.[1] };
  }
  const obsolete = (p: Placed) => {
    const s = text(p).trim();
    return s === 'Pending' || s === 'Removed' ? s : undefined;
  };
  /** The text in the development language, or else the first (DCL-010). */
  function caption(value: Placed | undefined): string {
    let first: string | undefined;
    if (value?.node.kind === K.LanguageList) {
      for (const l of childrenOf(value)) {
        const parts = [...childrenOf(l)];
        const words = parts.find((p) => p.node.kind === K.Text);
        const code = parts.find((p) => p.node.kind === K.LangCode);
        if (!words) {
          continue;
        }
        if (code && doc.slice(code) === 'ENU') {
          return text(words);
        }
        first ??= text(words);
      }
    }
    return first ?? '';
  }

  function readField(place: Placed): FieldDeclaration | undefined {
    const {
      columns: [id, , called, typed],
      property,
    } = entry(place);
    if (!id || !called) {
      return undefined;
    }
    const options = property('OptionString');
    const fieldClass = property('FieldClass');
    const formula = property('CalcFormula');
    const relation = property('TableRelation');
    const state = property('ObsoleteState');
    const gone = state && obsolete(state);
    return {
      ...(formula && { formula: type(formula) }),
      ...(relation && { relation: type(relation) }),
      ...(gone && { obsolete: gone }),
      ...(property('CaptionClass') && { captionClass: true }),
      id: Number(doc.slice(id)),
      name: name(called),
      at: called.start,
      type: typed ? text(typed) : '',
      class: fieldClass ? text(fieldClass) : 'Normal',
      options: options ? text(options) : '',
      caption: caption(property('CaptionML')),
    };
  }

  for (const object of childrenOf({ node: doc.root, start: 0 })) {
    if (object.node.kind !== K.ObjectDecl) {
      continue;
    }
    const o: ObjectDeclaration = {
      type: '',
      id: 0,
      name: '',
      at: object.start,
      table: 0,
      fields: [],
      functions: [],
      columns: [],
    };
    for (const part of childrenOf(object)) {
      if (part.node.kind === K.ObjectHeader) {
        let words = 0;
        for (const p of childrenOf(part)) {
          if (p.node.kind === K.Word && ++words === 2) {
            o.type = text(p);
          } else if (p.node.kind === K.Integer) {
            o.id = Number(doc.slice(p));
          } else if (p.node.kind === K.ObjectName) {
            o.name = text(p);
            o.at = p.start;
          }
        }
        continue;
      }
      if (part.node.kind !== K.Section) {
        continue;
      }
      let section = '';
      for (const p of childrenOf(part)) {
        const { kind } = p.node;
        if (kind === K.SectionName) {
          section = doc.slice(p);
        } else if (kind === K.Function) {
          const f = kept(p, readRoutine);
          if (f) {
            o.functions.push(f);
          }
        } else if (kind === K.Property && section === 'PROPERTIES') {
          const [n, , ...value] = childrenOf(p);
          const what = doc.slice(n);
          if (what === 'ObsoleteState') {
            const state = value.find((v) => !isTrivia(v.node.kind));
            if (state) {
              o.obsolete = obsolete(state);
            }
            continue;
          }
          if (what !== 'SourceTable' && what !== 'TableNo') {
            continue;
          }
          const reference = value.find((v) => v.node.kind === K.ObjectReference);
          if (reference) {
            for (const c of childrenOf(reference)) {
              if (c.node.kind === K.Integer) {
                o.table = Number(doc.slice(c));
              }
            }
          }
        } else if (kind === K.Entry && section === 'FIELDS') {
          const f = kept(p, readField);
          if (f) {
            o.fields.push(f);
          }
        } else if (kind === K.Entry && section === 'ELEMENTS' && o.type === 'Query') {
          const {
            columns: [, , kind, called],
            property,
          } = entry(p);
          if (/^dataitem$/i.test(kind ? doc.slice(kind).trim() : '')) {
            continue;
          }
          const source = property('DataSource');
          const method = property('Method');
          if (called) {
            o.columns.push({ name: name(called), at: called.start });
          } else if (!source && method && /^count$/i.test(doc.slice(method))) {
            o.columns.push({ name: 'Count_', at: method.start });
          } else if (source) {
            o.columns.push({
              name: names.keep(`${method ? `${doc.slice(method)}_` : ''}${identifier(doc.slice(source))}`),
              at: source.start,
            });
          }
        }
      }
    }
    if (o.type === 'Table') {
      o.table = o.id;
    }
    found.push(o);
  }
  return found;
}
