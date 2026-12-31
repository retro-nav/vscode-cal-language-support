import { type Variable, bound } from '../binding/binding.ts';
import type { FieldDeclaration, FunctionDeclaration } from '../../declarations/declarations.ts';
import { type Placed, childrenOf } from '../../document/document.ts';
import { endOf } from '../../document/place-queries.ts';
import { attributeBindings } from '../binding/events.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import { NameDeclarer, addVariable, systemVariable } from './name-declarer.ts';
import type { ObjectContext, SidesOfProperty } from './object-context.ts';
import { entriesOf, readEntry, referencedPage, saysPage, sectionName } from './object-sections.ts';
import { type Pieces, type Routine, type Units, routineReadOnce } from './pieces.ts';
import { declaredNamesOf } from '../binding/object-lookup.ts';
import { platformTrigger } from '../../platform/platform.ts';
import { type Type, typeOf } from '../../platform/types.ts';
import { namesField, typeMeaning } from '../binding/values.ts';
import { foldCase } from '../../text/fold-case.ts';

/** What code can see at one place of the object, on top of what the whole object declares. */
interface Surroundings {
  implicit?: Type;
  around?: Type[];
  isRequestPage: boolean;
  hasDamagedLocals?: boolean;
  sides?: SidesOfProperty;
}

/** Elements that hold names but no code. */
const VALUES = new Set<number>([
  SyntaxKind.ObjectReference,
  SyntaxKind.FieldList,
  SyntaxKind.CalcFormula,
  SyntaxKind.TableRelation,
  SyntaxKind.View,
  SyntaxKind.Link,
  SyntaxKind.FilterList,
  SyntaxKind.Permissions,
  SyntaxKind.SourceField,
  SyntaxKind.ElementReference,
]);
const isValue = (kind: number, property: string) =>
  VALUES.has(kind) || ((kind === SyntaxKind.Text || kind === SyntaxKind.Name) && namesField(property));

/** Everything that the pieces of one object have in common. */
interface WholeObject {
  context: ObjectContext;
  /** By the place of their name. */
  fields: Map<number, FieldDeclaration>;
  functions: Map<number, FunctionDeclaration>;
  fieldEntries: Set<number>;
  /** Found on the way, and read later. */
  routines: Routine[];
}

/** Reads an object from the outside: what stands outside its functions is read at once, and each function becomes a routine. */
export function readUnits(object: Placed, context: ObjectContext, { units, declared: names, routines }: Units) {
  const { declared, sections, ownRecord } = context;
  const isTable = declared.type === 'Table';
  const whole: WholeObject = {
    context,
    fields: new Map(isTable ? declared.fields.map((field) => [field.at, field]) : []),
    functions: new Map(declared.functions.map((declaration) => [declaration.at, declaration])),
    fieldEntries: new Set(isTable ? [...entriesOf(sections.get('FIELDS'))].map(({ start }) => start) : []),
    routines,
  };
  const outermost: Surroundings = {
    implicit: context.implicitRecord,
    around: ownRecord && declared.type === 'XMLport' ? [ownRecord] : undefined,
    isRequestPage: false,
  };
  new UnitReader(whole, { units, declared: names }).read(object, outermost);
}

class UnitReader {
  private readonly whole: WholeObject;
  private readonly context: ObjectContext;
  private readonly pieces: Pieces;
  private readonly declarer: NameDeclarer;

  constructor(whole: WholeObject, pieces: Pieces) {
    this.whole = whole;
    this.context = whole.context;
    this.pieces = pieces;
    this.declarer = new NameDeclarer(whole.context, pieces.declared);
  }

  /** Functions and fields are left for later. */
  read(place: Placed, surroundings: Surroundings, property = '') {
    const { kind } = place.node;
    const isField = kind === SyntaxKind.Entry && this.whole.fieldEntries.has(place.start);
    if (isField || kind === SyntaxKind.Function || kind === SyntaxKind.EventHandler) {
      this.whole.routines.push(this.routine(place, surroundings));
    } else {
      this.readNow(place, surroundings, property);
    }
  }

  private routine(place: Placed, surroundings: Surroundings): Routine {
    return routineReadOnce(place, () => {
      const pieces: Pieces = { units: [], declared: [] };
      new UnitReader(this.whole, pieces).readNow(place, surroundings, '');
      return pieces;
    });
  }

  private readNow(place: Placed, surroundings: Surroundings, property: string) {
    const { kind } = place.node;
    if (isValue(kind, property)) {
      this.addValue(place, property, surroundings);
      return;
    }
    switch (kind) {
      case SyntaxKind.Property:
        this.readProperty(place, surroundings);
        break;
      case SyntaxKind.Function:
      case SyntaxKind.EventHandler:
        this.readCode(place, this.declarer.locals(place), surroundings);
        break;
      case SyntaxKind.TriggerBody:
        this.readTrigger(place, property, surroundings);
        break;
      case SyntaxKind.ExpressionValue:
        this.addCode(place, new Map(), surroundings);
        break;
      case SyntaxKind.VarSection:
        break;
      case SyntaxKind.Raw:
        if (this.context.declared.type === 'Report') {
          this.whole.routines.push(this.context.layout.routine(this.context.doc, place));
        }
        break;
      case SyntaxKind.ObjectHeader:
        this.declareObject(place);
        break;
      default:
        this.readChildren(place, this.inside(place, surroundings), property);
    }
  }

  private readChildren(place: Placed, surroundings: Surroundings, property: string) {
    if (place.node.children) {
      for (const child of childrenOf(place)) {
        this.read(child, surroundings, property);
      }
    }
  }

  private readProperty(place: Placed, surroundings: Surroundings) {
    const [name, ...rest] = childrenOf(place);
    const property = this.context.doc.slice(name);
    for (const part of rest) {
      this.read(part, surroundings, property);
    }
  }

  private inside(place: Placed, surroundings: Surroundings): Surroundings {
    if (place.node.kind === SyntaxKind.Entry) {
      return this.insideEntry(place, surroundings);
    }
    if (place.node.kind === SyntaxKind.Section && sectionName(this.context.doc, place) === 'REQUESTPAGE') {
      return { ...surroundings, isRequestPage: true };
    }
    return surroundings;
  }

  private insideEntry(place: Placed, surroundings: Surroundings): Surroundings {
    this.declareField(place);
    if (this.context.declared.type === 'MenuSuite') {
      this.addMenuItem(place);
    }
    const inside = { ...surroundings };
    const entry = this.context.entries.get(place.start);
    if (entry) {
      inside.sides = entry.sides;
      if (entry.dataItem) {
        inside.implicit = entry.dataItem;
        inside.around = surroundings.implicit && [surroundings.implicit];
      }
      if (entry.element) {
        inside.around = [entry.element, ...(surroundings.around ?? [])];
      }
    }
    return { ...inside, sides: this.sidesOfRunObject(place) ?? inside.sides };
  }

  /** `RunObjectType=Page;RunObjectID=21` (OBJ-070) */
  private addMenuItem(entry: Placed) {
    const { doc, declared, workspace } = this.context;
    const { properties } = readEntry(doc, entry);
    const type = properties.get('RunObjectType');
    const id = properties.get('RunObjectID');
    const named = type && id && typeMeaning(workspace, declared, `${doc.slice(type)} ${doc.slice(id)}`);
    if (named) {
      this.pieces.declared.push({ ...bound(named.meaning, 'argument', named.type), start: id.start, end: endOf(id) });
    }
  }

  /** The page that an action opens says what the names in its `RunPageLink` and `RunPageView` belong to. */
  private sidesOfRunObject(entry: Placed): SidesOfProperty | undefined {
    const { context } = this;
    const reference = readEntry(context.doc, entry).properties.get('RunObject');
    if (!reference) {
      return undefined;
    }
    const target = saysPage(context.doc, reference)
      ? context.tableOf(referencedPage(context.doc, reference))
      : undefined;
    // Not in a page: the action stands in the trigger's record all the same.
    return (property) => (/^run/i.test(property) ? { left: target, right: context.pageRecord } : {});
  }

  // ---- code and values

  private readTrigger(place: Placed, property: string, surroundings: Surroundings) {
    const { declared, ownRecord } = this.context;
    const locals = this.declarer.locals(place);
    // A trigger's parameters are written nowhere in the text.
    const name = property.slice(property.lastIndexOf(':') + 1);
    for (const parameter of platformTrigger(name, declared.type === 'Table')?.params ?? []) {
      const type = typeOf(parameter.type ?? '');
      addVariable(locals, { name: parameter.name, type, at: -1, scope: 'parameter', byReference: parameter.byRef });
    }
    if (declared.type === 'Codeunit' && property === 'OnRun' && ownRecord) {
      addVariable(locals, systemVariable('Rec', ownRecord));
      this.readCode(place, locals, { ...surroundings, implicit: ownRecord });
    } else {
      this.readCode(place, locals, surroundings);
    }
  }

  private readCode(routine: Placed, locals: Map<string, Variable>, surroundings: Surroundings) {
    const { doc, declared, workspace } = this.context;
    let hasDamagedLocals = false;
    for (const part of childrenOf(routine)) {
      switch (part.node.kind) {
        case SyntaxKind.Block:
          this.addCode(part, locals, { ...surroundings, hasDamagedLocals });
          break;
        case SyntaxKind.VarSection:
          hasDamagedLocals = part.node.hasProblem;
          break;
        case SyntaxKind.Attribute:
          this.pieces.declared.push(...attributeBindings(doc, part, declared, workspace));
          break;
        case SyntaxKind.Ident:
        case SyntaxKind.QuotedIdent:
          this.declareFunction(part);
          break;
      }
    }
  }

  private addCode(place: Placed, locals: Map<string, Variable>, surroundings: Surroundings) {
    const { implicit, around, isRequestPage, hasDamagedLocals } = surroundings;
    if (isRequestPage) {
      addVariable(locals, systemVariable('CurrPage', { kind: 'CurrPage' }));
    }
    const { declared, globals, controls, namelessRecords } = this.context;
    // Code cannot name the data items of a query (OBJ-053), so no name in it could be theirs.
    const nameless = namelessRecords.length && declared.type !== 'Query' ? namelessRecords : undefined;
    this.pieces.units.push({
      place,
      scope: { object: declared, globals, controls, nameless, locals, hasDamagedLocals, implicit, around },
    });
  }

  private addValue(place: Placed, property: string, { implicit, sides }: Surroundings) {
    const { declared, records, namelessRecords } = this.context;
    this.pieces.units.push({
      place,
      property,
      sides: {
        left: implicit,
        right: implicit,
        ...sides?.(property),
        object: declared,
        records,
        hidden: namelessRecords[0],
      },
    });
  }

  // ---- what is declared here

  private declareObject(header: Placed) {
    const { declared } = this.context;
    for (const part of childrenOf(header)) {
      if (part.node.kind === SyntaxKind.ObjectName || part.node.kind === SyntaxKind.Integer) {
        const { type, name, id } = declared;
        this.declarer.declare(part, { is: 'object', type, object: declared, name, id });
      }
    }
  }

  private declareFunction(name: Placed) {
    const declaration = this.whole.functions.get(name.start);
    if (declaration) {
      const meaning = { is: 'function', object: this.context.declared, function: declaration } as const;
      this.declarer.declare(name, meaning, typeOf(declaration.returns));
      const first = declaredNamesOf(this.context.declared).functions.get(foldCase(declaration.name));
      if (declaration.name && first !== declaration) {
        this.declarer.markRepeated(name.start);
      }
    }
  }

  private declareField(entry: Placed) {
    const { fields } = this.whole;
    if (!fields.size) {
      return;
    }
    for (const column of childrenOf(entry)) {
      const field = column.node.kind === SyntaxKind.Column ? fields.get(column.start) : undefined;
      if (field) {
        const meaning = { is: 'field', table: this.context.declared, field } as const;
        this.declarer.declare(column, meaning, typeOf(field.type, field.options));
        return;
      }
    }
  }
}
