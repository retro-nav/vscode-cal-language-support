import {
  type Binding,
  type Bound,
  type Meaning,
  type Variable,
  type Workspace,
  bound,
  findObject,
  named,
} from './binder.ts';
import { type ObjectDeclaration, unquoted } from './declarations.ts';
import { type Placed, childrenOf } from './document.ts';
import { K, isTrivia } from './kinds.ts';
import { fold } from './platform.ts';
import { OBJECT_KINDS, type Type, typeOf } from './types.ts';

/**
 * Which table the names in a property belong to (PRP-013, PRP-020, PRP-030). A side is a record; the page whose table cannot be seen; or
 * undefined, when it is not even known which object it is.
 */
export interface Sides {
  object: ObjectDeclaration;
  /** Plain field names, and those left of `=`. */
  left?: Type;
  /** Inside `FIELD(…)`. */
  right?: Type;
  /** Data items and table elements by their names (PRP-031, PRP-033). */
  records: ReadonlyMap<string, Variable>;
  /** One of them has the name of a table that is not here, so any other name could be its name (RES-004). */
  hidden?: Type;
  /** The column that a `ColumnFilter` stands on (PRP-021). */
  column?: { name: string; at: number; type: Type; field: string };
}

/** Properties of which the value is the plain name of a field. */
const PLAIN = new Set(['datasource', 'altsearchfield']);
export const namesField = (property: string) => PLAIN.has(fold(property));
/** What a number without a word stands for: `TableNo=18` (PRP-001). */
const kindOf = (property: string) => (/page|form/i.test(property) ? 'Page' : 'Table');

/** Somebody is writing a name at `at`; what could stand there is put into `offer`. */
export interface Wanted {
  at: number;
  offer?: {
    fields?: ObjectDeclaration;
    objects?: string;
    records?: true;
    options?: string[] /** The object whose names belong here could not be seen. */;
    unseen?: true;
  };
}

/** The meaning of the names in one property value that is not code. */
export function valueBindings(
  workspace: Workspace,
  text: string,
  value: Placed,
  property: string,
  sides: Sides,
  wanted?: Wanted,
): Binding[] {
  const found: Binding[] = [];
  const slice = (p: Placed) => text.slice(p.start, p.start + p.node.width);
  const put = (p: Placed, b: Bound) => {
    found.push({ ...b, start: p.start, end: p.start + p.node.width });
  };
  const leaf = (p: Placed) => {
    for (const c of childrenOf(p)) {
      if (!isTrivia(c.node.kind) && c.node.width) {
        return c;
      }
    }
    return undefined;
  };

  function field(place: Placed | undefined, type: Type | undefined) {
    if (!place) {
      return;
    }
    const name = unquoted(slice(place));
    const owner = type && findObject(workspace, sides.object, type);
    if (wanted?.at === place.start) {
      wanted.offer = owner && type.kind === 'Record' ? { fields: owner } : { unseen: true };
    }
    if (!owner || type.kind !== 'Record') {
      put(
        place,
        bound({ is: 'unknown', why: type && type.kind !== 'Record' ? 'object' : 'table', missing: type }, 'member'),
      );
      return;
    }
    const number = /^Field(\d+)$/i.exec(name); // PRP-004
    const f =
      named(owner).fields.get(fold(name)) ??
      (number ? owner.fields.find((x) => x.id === Number(number[1])) : undefined);
    if (f) {
      put(place, bound({ is: 'field', table: owner, field: f }, 'member', typeOf(f.type, f.options)));
    } else {
      put(place, bound({ is: 'no member', of: 'Record' }, 'member'));
    }
  }
  /** An object by number, or by name (PRP-004, PRP-005). */
  function object(place: Placed, kind: string, written = unquoted(slice(place))): Type {
    if (wanted?.at === place.start) {
      wanted.offer = { objects: kind };
    }
    const number = new RegExp(`^(?:${kind})?\\s*(\\d+)$`, 'i').exec(written);
    const type: Type = {
      kind: kind === 'Table' ? 'Record' : kind,
      ...(number ? { id: Number(number[1]) } : { object: written }),
    };
    let o = findObject(workspace, sides.object, number ? { ...type, object: undefined } : type);
    if (!o && number) {
      const byName = workspace.named(kind, written);
      if (byName) {
        o = byName;
        type.id = o.id;
      }
    }
    if (o) {
      type.id = o.id;
    }
    put(place, bound({ is: 'object', type: kind, object: o, name: written, id: type.id }, 'member', type));
    return type;
  }
  function element(place: Placed): Type | undefined {
    const name = leaf(place);
    if (!name) {
      return undefined;
    }
    if (wanted?.at === name.start) {
      wanted.offer = { records: true };
    }
    const v = sides.records.get(fold(unquoted(slice(name)))) ?? sides.records.get(fold(slice(name)));
    put(
      name,
      v
        ? bound({ is: 'variable', variable: v }, 'member', v.type)
        : bound(
            sides.hidden ? { is: 'unknown', why: 'table', missing: sides.hidden } : { is: 'no member', of: '' },
            'member',
          ),
    );
    return v?.type;
  }
  /** `CONST(Item)` and `FILTER(Order|Invoice)`: members of the option on the left (PRP-055). */
  function constant(place: Placed, type: Type, of?: Meaning) {
    if (type.kind !== 'Option' || !type.options) {
      return;
    }
    if (wanted && wanted.at >= place.start && wanted.at < place.start + place.node.width) {
      wanted.offer = { options: type.options };
    }
    const written = slice(place);
    const options = type.options.map((o) => fold(o.trim()));
    const one = (from: number, to: number) => {
      while (from < to && written[from] === ' ') {
        from++;
      }
      while (to > from && written[to - 1] === ' ') {
        to--;
      }
      const ordinal = to > from ? options.indexOf(fold(unquoted(written.slice(from, to)))) : -1;
      if (ordinal >= 0) {
        found.push({
          ...bound({ is: 'option', name: type.options![ordinal], ordinal, of }, 'member', type),
          start: place.start + from,
          end: place.start + to,
        });
      }
      return ordinal >= 0;
    };
    if (!written.trim() && options.includes('')) {
      found.push({
        ...bound(
          { is: 'option', name: type.options[options.indexOf('')], ordinal: options.indexOf(''), of },
          'member',
          type,
        ),
        start: place.start,
        end: place.start + written.length,
      });
      return;
    }
    if (one(0, written.length)) {
      return;
    }
    // A name may hold `&` itself: `Sail & Oar`.
    for (const part of written.matchAll(/\.\.|[|<>=()]|((?:(?!\.\.)[^|<>=()])+)/g)) {
      if (part[1] && !one(part.index, part.index + part[0].length)) {
        for (const piece of part[0].matchAll(/[^&]+/g)) {
          one(part.index + piece.index, part.index + piece.index + piece[0].length);
        }
      }
    }
  }

  /** `Field=FIELD(Field)`, `Field=CONST(…)`, `Field=Element.Field`; the fields on the left are those of `left`. */
  function filter(place: Placed, left: Type | undefined, right: Type | undefined) {
    let seen = false;
    let other = right;
    let known: Type | undefined;
    let of: Meaning | undefined;
    for (const c of childrenOf(place)) {
      if (c.node.kind === K.FieldReference) {
        const name = leaf(c);
        if (seen) {
          field(name, other);
        } else if (name && sides.column && fold(property) === 'columnfilter') {
          const { column } = sides;
          const mine = [column.name, column.field].some((n) => fold(n) === fold(slice(name)));
          known = column.type;
          if (wanted?.at === name.start) {
            wanted.offer = { options: [column.name] };
          }
          put(
            name,
            bound(
              mine
                ? { is: 'column', name: column.name, at: column.at, type: column.type }
                : { is: 'unknown', why: 'rule' },
              'member',
              known,
            ),
          );
        } else {
          field(name, left);
          known = found[found.length - 1]?.type;
          of = found[found.length - 1]?.meaning;
        }
        seen = true;
      } else if (c.node.kind === K.ElementReference) {
        other = element(c);
      } else if (c.node.kind === K.Text && known) {
        constant(c, known, of);
      }
    }
  }
  function filters(place: Placed, left: Type | undefined, right: Type | undefined) {
    for (const c of childrenOf(place)) {
      if (c.node.kind === K.Filter) {
        filter(c, left, right);
      }
    }
  }
  const fields = (place: Placed, type: Type | undefined) => {
    for (const c of childrenOf(place)) {
      if (c.node.kind === K.FieldReference) {
        field(leaf(c), type);
      }
    }
  };
  function target(place: Placed) {
    let table: Type | undefined;
    for (const c of childrenOf(place)) {
      if (c.node.kind === K.TableReference) {
        const name = leaf(c);
        if (name) {
          table = object(name, 'Table');
        }
      } else if (c.node.kind === K.FieldReference) {
        field(leaf(c), table);
      } else if (c.node.kind === K.Filter) {
        filter(c, table, sides.right);
      }
    }
  }

  switch (value.node.kind) {
    case K.ObjectReference: {
      const parts = [...childrenOf(value)].filter((c) => !isTrivia(c.node.kind) && c.node.width);
      const word = parts.find((c) => c.node.kind === K.Word);
      const name = parts.find((c) => c.node.kind !== K.Word);
      const kind = word ? objectWord(slice(word)) : kindOf(property);
      if (name && kind) {
        object(name, kind);
        if (name.node.kind === K.Integer && word) {
          found[found.length - 1].start = word.start;
        }
      }
      break;
    }
    case K.FieldList:
      fields(value, sides.left);
      break;
    case K.CalcFormula:
      for (const c of childrenOf(value)) {
        if (c.node.kind === K.RelationTarget) {
          target(c);
        }
      }
      break;
    case K.TableRelation:
      for (const c of childrenOf(value)) {
        if (c.node.kind === K.RelationTarget) {
          target(c);
        } else if (c.node.kind === K.Filter) {
          filter(c, sides.right, sides.right);
        }
      }
      break;
    case K.View:
      for (const c of childrenOf(value)) {
        if (c.node.kind === K.Sorting) {
          for (const l of childrenOf(c)) {
            if (l.node.kind === K.FieldList) {
              fields(l, sides.left);
            }
          }
        } else if (c.node.kind === K.Filter) {
          filter(c, sides.left, sides.right);
        }
      }
      break;
    case K.FilterList:
    case K.Link:
      filters(value, sides.left, sides.right);
      break;
    case K.Permissions:
      for (const p of childrenOf(value)) {
        if (p.node.kind === K.Permission) {
          const [word, name] = [...childrenOf(p)].filter((c) => !isTrivia(c.node.kind));
          const kind = objectWord(slice(word));
          if (name && kind) {
            object(name, kind);
          }
        }
      }
      break;
    case K.SourceField: {
      let type = sides.left;
      for (const c of childrenOf(value)) {
        if (c.node.kind === K.ElementReference) {
          type = element(c);
        } else if (c.node.kind === K.FieldReference) {
          field(leaf(c), type);
        }
      }
      break;
    }
    case K.ElementReference:
      element(value);
      break;
    case K.Text:
    case K.Name:
      if (namesField(property)) {
        field(value, sides.left);
      }
      break;
  }
  return found;
}
/** `Table`, `Page` … as the workspace writes it. Forms and Dataports do not exist in NAV 2018. */
export const objectWord = (word: string) => (/^table(?:data)?$/i.test(word) ? 'Table' : OBJECT_KINDS[fold(word)]);
/** What a type in a declaration names: `Record 18`. `at` and `end` are places in what was written. */
export function typeMeaning(
  workspace: Workspace,
  self: ObjectDeclaration,
  written: string,
): { at: number; end: number; meaning: Meaning; type: Type } | undefined {
  const m = /^(?:ARRAY\s*\[[^\]]*\]\s*OF\s+)?(?:TEMPORARY\s+)?/i.exec(written)!;
  const rest = /^([A-Za-z]+)\s+(\d+|"[^"]*")/.exec(written.slice(m[0].length));
  const kind = rest && OBJECT_KINDS[fold(rest[1])];
  if (!kind) {
    return undefined;
  }
  const type = typeOf(written.replace(/\s+/g, ' '));
  const object = findObject(workspace, self, type);
  return {
    at: m[0].length,
    end: m[0].length + rest[0].length,
    type,
    meaning: { is: 'object', type: kind, object, name: object?.name ?? unquoted(rest[2]), id: type.id ?? object?.id },
  };
}
