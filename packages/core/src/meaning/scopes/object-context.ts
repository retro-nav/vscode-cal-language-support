import type { Scope, Variable, Workspace } from '../binding/binding.ts';
import type { ObjectDeclaration } from '../../declarations/declarations.ts';
import type { CalDocument, Placed } from '../../document/document.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import { LayoutNames } from './layout-names.ts';
import type { ObjectSource } from './name-declarer.ts';
import { unquoted } from '../../declarations/names.ts';
import { findObject } from '../binding/object-lookup.ts';
import { isYes, propertyOf, referencedNumber, sectionName, sectionsOf } from './object-sections.ts';
import { eachOfKind } from '../../document/place-queries.ts';
import { foldCase } from '../../platform/platform.ts';
import type { Type } from '../../platform/types.ts';
import type { Sides } from '../binding/values.ts';

/** Which tables the names in the properties of an entry belong to, for each property. Asked late, when all entries are known. */
export type SidesOfProperty = (property: string) => Omit<Sides, 'object' | 'records' | 'hidden'>;

/** What an entry of a list adds for the code and the values inside it. */
export interface EntryContext {
  sides: SidesOfProperty;
  /** The record of a dataset's entry: its own, or for a column that of the data item around it (OBJ-032). */
  dataItem?: Type;
  /** The record of a table element of an XMLport. */
  element?: Type;
}

/** What all code of one object can see and what its entries mean, apart from where each piece of code stands. */
export class ObjectContext implements ObjectSource {
  readonly doc: CalDocument;
  readonly declared: ObjectDeclaration;
  readonly workspace: Workspace;
  readonly sections: ReadonlyMap<string, Placed>;

  readonly globals = new Map<string, Variable>();
  readonly controls: NonNullable<Scope['controls']> = new Map();
  /** Data items and table elements by name. */
  readonly records = new Map<string, Variable>();
  /** Those whose name nobody knows, because their table is not here (RES-004). */
  readonly namelessRecords: Type[] = [];
  /** By the place where the entry begins. */
  readonly entries = new Map<number, EntryContext>();
  readonly layout = new LayoutNames();
  /** The record that the object, or its request page, stands on (OBJ-001). */
  readonly ownRecord: Type | undefined;

  constructor(object: Placed, { doc, declared, workspace }: ObjectSource) {
    this.doc = doc;
    this.declared = declared;
    this.workspace = workspace;
    this.sections = sectionsOf(doc, object);
    this.ownRecord = this.findOwnRecord();
  }

  requestPageSection(name: string): Placed | undefined {
    const requestPage = this.sections.get('REQUESTPAGE');
    if (requestPage) {
      for (const section of eachOfKind(requestPage, SyntaxKind.Section)) {
        if (sectionName(this.doc, section) === name) {
          return section;
        }
      }
    }
    return undefined;
  }

  private findOwnRecord(): Type | undefined {
    const { type, table } = this.declared;
    const hasRequestPage = type === 'Report' || type === 'XMLport';
    const id = hasRequestPage
      ? referencedNumber(this.doc, propertyOf(this.doc, this.requestPageSection('PROPERTIES'), 'SourceTable'))
      : table;
    if (!id) {
      return undefined;
    }
    const isTemporary =
      type === 'Page' && isYes(this.doc, propertyOf(this.doc, this.sections.get('PROPERTIES'), 'SourceTableTemporary')); // OBJ-023
    return { kind: 'Record', id, ...(isTemporary && { temporary: true }) };
  }

  /** The table of the page, or of the request page; a table's own. */
  get pageRecord(): Type | undefined {
    const { table } = this.declared;
    return this.ownRecord ?? (table ? { kind: 'Record', id: table } : undefined);
  }

  /** Whose members need no name outside data items, and in every function (OBJ-002, OBJ-036, OBJ-052). */
  get implicitRecord(): Type | undefined {
    switch (this.declared.type) {
      case 'Query':
        return { kind: 'Query', id: this.declared.id };
      case 'Codeunit': // only its `OnRun` has a record (OBJ-003)
      case 'XMLport':
        return undefined;
      default:
        return this.ownRecord;
    }
  }

  name(place: Placed): string {
    return unquoted(this.doc.slice(place));
  }

  object(type: Type): ObjectDeclaration | undefined {
    return findObject(this.workspace, this.declared, type);
  }

  /** The record of a data item or element that a property names. */
  recordNamed(name: Placed): Type | undefined {
    return this.records.get(foldCase(this.name(name)))?.type;
  }

  /** The record of that page; the page itself where it cannot be seen (RES-004). */
  tableOf(page: Type | undefined): Type | undefined {
    const object = page && this.object(page);
    if (!object) {
      return page;
    }
    return object.table ? { kind: 'Record', id: object.table } : undefined;
  }
}
