import { findObject, declaredNamesOf, kindOfObject } from './object-lookup.ts';
import { type FieldDeclaration, type ObjectDeclaration, unquoted } from '../../declarations/declarations.ts';
import { type Placed, childrenOf } from '../../document/document.ts';
import { SyntaxKind, isTrivia } from '../../syntax/kinds.ts';
import { optionBindings } from './option-bindings.ts';
import { childrenOfKind, covers, endOf, solidChildrenOf } from '../../document/place-queries.ts';
import { foldCase } from '../../text/fold-case.ts';
import { OBJECT_KINDS, type Type, typeOf } from '../../platform/types.ts';
import { type Binding, type Bound, type Meaning, type Variable, type Workspace, bound } from './binding.ts';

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

/** Somebody is writing a name at `at`; what could stand there is put into `offer`. */
export interface Wanted {
  at: number;
  offer?: {
    fields?: ObjectDeclaration;
    objects?: string;
    records?: true;
    options?: string[];
    /** The object whose names belong here could not be seen. */
    unseen?: true;
  };
}

/** What is left of `=` in a filter: constants on the right are members of its option. */
interface Compared {
  type: Type;
  meaning?: Meaning;
}

/** Properties of which the value is the plain name of a field. */
const FIELD_NAME_PROPERTIES = new Set(['datasource', 'altsearchfield']);
export const namesField = (property: string): boolean => FIELD_NAME_PROPERTIES.has(foldCase(property));

/** What a number without a word stands for: `TableNo=18` (PRP-001). */
const impliedObjectType = (property: string) => (/page|form/i.test(property) ? 'Page' : 'Table');

/** `Table`, `Page` … as the workspace writes it. Forms and Dataports do not exist in NAV 2018. */
export const objectTypeOf = (word: string): string | undefined =>
  /^table(?:data)?$/i.test(word) ? 'Table' : OBJECT_KINDS[foldCase(word)];

/** By its name, or by number: `Field3` (PRP-004). */
function fieldOf(owner: ObjectDeclaration, name: string): FieldDeclaration | undefined {
  const byName = declaredNamesOf(owner).fields.get(foldCase(name));
  if (byName) {
    return byName;
  }
  const number = /^Field(\d+)$/i.exec(name);
  return number ? owner.fields.find((field) => field.id === Number(number[1])) : undefined;
}

function firstSolid(place: Placed): Placed | undefined {
  for (const child of childrenOf(place)) {
    if (!isTrivia(child.node.kind) && child.node.width) {
      return child;
    }
  }
  return undefined;
}

export interface ValueContext {
  workspace: Workspace;
  text: string;
  property: string;
  sides: Sides;
  wanted?: Wanted;
}

/** Gives the names in one property value that is not code their meaning. */
export class ValueBinder {
  private readonly workspace: Workspace;
  private readonly text: string;
  private readonly property: string;
  private readonly sides: Sides;
  private readonly wanted?: Wanted;
  private readonly found: Binding[] = [];

  constructor({ workspace, text, property, sides, wanted }: ValueContext) {
    this.workspace = workspace;
    this.text = text;
    this.property = property;
    this.sides = sides;
    this.wanted = wanted;
  }

  bind(value: Placed): Binding[] {
    const { left, right } = this.sides;
    switch (value.node.kind) {
      case SyntaxKind.ObjectReference:
        this.objectReference(value);
        break;
      case SyntaxKind.FieldList:
        this.fields(value, left);
        break;
      case SyntaxKind.CalcFormula:
      case SyntaxKind.TableRelation:
        this.targets(value);
        break;
      case SyntaxKind.View:
        this.view(value);
        break;
      case SyntaxKind.FilterList:
      case SyntaxKind.Link:
        this.filters(value, left, right);
        break;
      case SyntaxKind.Permissions:
        this.permissions(value);
        break;
      case SyntaxKind.SourceField:
        this.sourceField(value);
        break;
      case SyntaxKind.ElementReference:
        this.element(value);
        break;
      case SyntaxKind.Text:
      case SyntaxKind.Name:
        if (namesField(this.property)) {
          this.field(value, left);
        }
        break;
    }
    return this.found;
  }

  private slice(place: Placed): string {
    return this.text.slice(place.start, endOf(place));
  }
  private put(place: Placed, meaning: Bound) {
    this.found.push({ ...meaning, start: place.start, end: endOf(place) });
  }
  private offer(place: Placed, offer: NonNullable<Wanted['offer']>) {
    if (this.wanted?.at === place.start) {
      this.wanted.offer = offer;
    }
  }

  // ---- values

  private objectReference(value: Placed) {
    const parts = solidChildrenOf(value).filter((part) => part.node.width);
    const word = parts.find((part) => part.node.kind === SyntaxKind.Word);
    const name = parts.find((part) => part.node.kind !== SyntaxKind.Word);
    const type = word ? objectTypeOf(this.slice(word)) : impliedObjectType(this.property);
    if (!name || !type) {
      return;
    }
    this.object(name, type);
    if (name.node.kind === SyntaxKind.Integer && word) {
      this.found[this.found.length - 1].start = word.start;
    }
  }

  /** The conditions of a `TableRelation` stand between its targets, and are about the record itself (PRP-013). */
  private targets(value: Placed) {
    for (const child of childrenOf(value)) {
      if (child.node.kind === SyntaxKind.RelationTarget) {
        this.target(child);
      } else if (child.node.kind === SyntaxKind.Filter && value.node.kind === SyntaxKind.TableRelation) {
        this.filter(child, this.sides.right, this.sides.right);
      }
    }
  }
  private target(place: Placed) {
    let table: Type | undefined;
    for (const child of childrenOf(place)) {
      if (child.node.kind === SyntaxKind.TableReference) {
        const name = firstSolid(child);
        table = name ? this.object(name, 'Table') : table;
      } else if (child.node.kind === SyntaxKind.FieldReference) {
        this.field(firstSolid(child), table);
      } else if (child.node.kind === SyntaxKind.Filter) {
        this.filter(child, table, this.sides.right);
      }
    }
  }

  private view(value: Placed) {
    for (const child of childrenOf(value)) {
      if (child.node.kind === SyntaxKind.Sorting) {
        for (const list of childrenOfKind(child, SyntaxKind.FieldList)) {
          this.fields(list, this.sides.left);
        }
      } else if (child.node.kind === SyntaxKind.Filter) {
        this.filter(child, this.sides.left, this.sides.right);
      }
    }
  }

  private permissions(value: Placed) {
    for (const permission of childrenOfKind(value, SyntaxKind.Permission)) {
      const [word, name] = solidChildrenOf(permission);
      const type = objectTypeOf(this.slice(word));
      if (name && type) {
        this.object(name, type);
      }
    }
  }

  private sourceField(value: Placed) {
    let owner = this.sides.left;
    for (const child of childrenOf(value)) {
      if (child.node.kind === SyntaxKind.ElementReference) {
        owner = this.element(child);
      } else if (child.node.kind === SyntaxKind.FieldReference) {
        this.field(firstSolid(child), owner);
      }
    }
  }

  // ---- filters

  private filters(place: Placed, left: Type | undefined, right: Type | undefined) {
    for (const filter of childrenOfKind(place, SyntaxKind.Filter)) {
      this.filter(filter, left, right);
    }
  }
  /** `Field=FIELD(Field)`, `Field=CONST(…)`, `Field=Element.Field`; the fields on the left are those of `left`. */
  private filter(place: Placed, left: Type | undefined, right: Type | undefined) {
    let isLeftSide = true;
    let owner = right;
    let compared: Compared | undefined;
    for (const child of childrenOf(place)) {
      if (child.node.kind === SyntaxKind.FieldReference) {
        if (isLeftSide) {
          compared = this.comparedField(firstSolid(child), left);
        } else {
          this.field(firstSolid(child), owner);
        }
        isLeftSide = false;
      } else if (child.node.kind === SyntaxKind.ElementReference) {
        owner = this.element(child);
      } else if (child.node.kind === SyntaxKind.Text && compared) {
        this.constant(child, compared);
      }
    }
  }
  private comparedField(name: Placed | undefined, left: Type | undefined): Compared | undefined {
    if (!name) {
      return undefined;
    }
    const { column } = this.sides;
    if (column && foldCase(this.property) === 'columnfilter') {
      return this.column(name, column);
    }
    this.field(name, left);
    return this.found.at(-1);
  }
  private column(name: Placed, column: NonNullable<Sides['column']>): Compared {
    const { type } = column;
    const isThisColumn = [column.name, column.field].some((other) => foldCase(other) === foldCase(this.slice(name)));
    this.offer(name, { options: [column.name] });
    this.put(
      name,
      bound(
        isThisColumn ? { is: 'column', name: column.name, at: column.at, type } : { is: 'unknown', why: 'rule' },
        'member',
        type,
      ),
    );
    return { type };
  }
  /** `CONST(Item)` and `FILTER(Order|Invoice)`: members of the option on the left (PRP-055). */
  private constant(place: Placed, { type, meaning }: Compared) {
    if (type.kind !== 'Option' || !type.options) {
      return;
    }
    if (this.wanted && covers(place, this.wanted.at)) {
      this.wanted.offer = { options: type.options };
    }
    this.found.push(...optionBindings(this.slice(place), place.start, type, meaning));
  }

  // ---- names

  private fields(list: Placed, owner: Type | undefined) {
    for (const reference of childrenOfKind(list, SyntaxKind.FieldReference)) {
      this.field(firstSolid(reference), owner);
    }
  }
  private field(place: Placed | undefined, type: Type | undefined) {
    if (!place) {
      return;
    }
    const table = type?.kind === 'Record' ? findObject(this.workspace, this.sides.object, type) : undefined;
    this.offer(place, table ? { fields: table } : { unseen: true });
    if (!table) {
      const why = type && type.kind !== 'Record' ? 'object' : 'table';
      this.put(place, bound({ is: 'unknown', why, missing: type }, 'member'));
      return;
    }
    const field = fieldOf(table, unquoted(this.slice(place)));
    this.put(
      place,
      field
        ? bound({ is: 'field', table, field }, 'member', typeOf(field.type, field.options))
        : bound({ is: 'no member', of: 'Record' }, 'member'),
    );
  }

  /** An object by number, or by name (PRP-004, PRP-005). */
  private object(place: Placed, objectType: string): Type {
    this.offer(place, { objects: objectType });
    const written = unquoted(this.slice(place));
    const number = new RegExp(`^(?:${objectType})?\\s*(\\d+)$`, 'i').exec(written);
    const type: Type = {
      kind: kindOfObject(objectType),
      ...(number ? { id: Number(number[1]) } : { object: written }),
    };
    const object =
      findObject(this.workspace, this.sides.object, type) ??
      (number ? this.workspace.named(objectType, written) : undefined);
    if (object) {
      type.id = object.id;
    }
    this.put(place, bound({ is: 'object', type: objectType, object, name: written, id: type.id }, 'member', type));
    return type;
  }

  private element(place: Placed): Type | undefined {
    const name = firstSolid(place);
    if (!name) {
      return undefined;
    }
    this.offer(name, { records: true });
    const { records } = this.sides;
    const written = this.slice(name);
    const variable = records.get(foldCase(unquoted(written))) ?? records.get(foldCase(written));
    this.put(name, variable ? bound({ is: 'variable', variable }, 'member', variable.type) : this.missingElement());
    return variable?.type;
  }
  private missingElement(): Bound {
    const { hidden } = this.sides;
    return bound(hidden ? { is: 'unknown', why: 'table', missing: hidden } : { is: 'no member', of: '' }, 'member');
  }
}
