import type { Meaning, Variable } from '../binding/binding.ts';
import type { ColumnDeclaration } from '../../declarations/declarations.ts';
import type { Placed } from '../../document/document.ts';
import { type NameDeclarer, addVariable } from './name-declarer.ts';
import { identifier, unquoted } from '../../declarations/names.ts';
import type { ObjectContext } from './object-context.ts';
import { declaredNamesOf } from '../binding/object-lookup.ts';
import { type ObjectEntry, entriesOf, isYes, readEntry, referencedNumber } from './object-sections.ts';
import { foldCase } from '../../platform/platform.ts';
import { type Type, UNKNOWN, typeOf } from '../../platform/types.ts';

/** Which record stands around an entry. The entries of a tree stand in a flat list, and each says how deep it is (OBJ-032). */
class RecordNesting {
  private readonly open: { level: number; record?: Type }[] = [];

  /** The record around an entry on this level. */
  around(level: number): Type | undefined {
    while (this.open.length && this.open[this.open.length - 1].level >= level) {
      this.open.pop();
    }
    return this.open[this.open.length - 1]?.record;
  }

  enter(level: number, record: Type | undefined) {
    this.open.push({ level, record });
  }
}

interface RecordEntry {
  /** Where its own name stands, if the column or property for it is there. */
  name: Placed | undefined;
  table: Placed | undefined;
  temporary: Placed | undefined;
  at: number;
  scope: Variable['scope'];
}

/** Reads the entries that bring records of their own: data items (OBJ-030) and the table elements of an XMLport (OBJ-040). */
export class RecordEntryReader {
  private readonly context: ObjectContext;
  private readonly declarer: NameDeclarer;
  /** By the place of their name. */
  private readonly queryColumns: Map<number, ColumnDeclaration>;

  constructor(context: ObjectContext, declarer: NameDeclarer) {
    this.context = context;
    this.declarer = declarer;
    this.queryColumns = new Map(context.declared.columns.map((column) => [column.at, column]));
  }

  read() {
    const { sections, declared } = this.context;
    switch (declared.type) {
      case 'Report':
        this.readDataset(sections.get('DATASET'));
        this.readLabels(sections.get('LABELS'));
        break;
      case 'Query':
        this.readDataset(sections.get('ELEMENTS'));
        break;
      case 'XMLport':
        this.readElements(sections.get('ELEMENTS'));
        break;
    }
  }

  // ---- data items and columns

  private readDataset(section: Placed | undefined) {
    const nesting = new RecordNesting();
    for (const place of entriesOf(section)) {
      const entry = readEntry(this.context.doc, place);
      const [, indent, kind] = entry.columns;
      const level = Number(indent) || 0;
      const parent = nesting.around(level);
      if (foldCase(kind ?? '') === 'dataitem') {
        nesting.enter(level, this.readDataItem(place, entry, parent));
      } else {
        this.readColumn(place, entry, parent);
      }
    }
  }

  private readDataItem(place: Placed, { places, properties }: ObjectEntry, parent: Type | undefined): Type | undefined {
    const record = this.addRecord({
      name: places[3],
      table: properties.get('DataItemTable'),
      temporary: properties.get('Temporary'),
      at: place.start,
      scope: 'data item',
    });
    const linked = properties.get('DataItemLinkReference');
    this.context.entries.set(place.start, {
      dataItem: this.inReport(record),
      sides: () => ({ left: record, right: linked ? this.context.recordNamed(linked) : parent }), // PRP-030
    });
    return record;
  }

  private readColumn(place: Placed, { places, properties }: ObjectEntry, parent: Type | undefined) {
    const { doc, declared, entries } = this.context;
    const name = places[3]?.node.width ? places[3] : undefined;
    const source = properties.get('DataSource');
    const start = (name ?? source)?.start;
    const column = start === undefined ? undefined : this.queryColumns.get(start);
    if (name && declared.type === 'Report') {
      this.declareReportColumn(name, isYes(doc, properties.get('IncludeCaption')));
    } else if (name && column) {
      const meaning: Meaning = { is: 'column', name: column.name, at: column.at, type: UNKNOWN, object: declared };
      this.declarer.declare(name, meaning);
    }
    const table = source && parent && this.context.object(parent);
    const field = table && declaredNamesOf(table).fields.get(foldCase(doc.slice(source)));
    entries.set(place.start, {
      dataItem: this.inReport(parent),
      sides: () => ({
        left: parent,
        column: column && {
          ...column,
          field: source ? doc.slice(source) : '',
          type: field ? typeOf(field.type, field.options) : UNKNOWN,
        },
      }),
    });
  }

  /** Only in a report do names without a record belong to a data item (OBJ-032); in a query they are the query's own (OBJ-052). */
  private inReport(record: Type | undefined): Type | undefined {
    return this.context.declared.type === 'Report' ? record : undefined;
  }

  private declareReportColumn(place: Placed, includesCaption: boolean) {
    const name = this.context.name(place);
    const meaning: Meaning = { is: 'column', name, at: place.start, type: UNKNOWN };
    this.declarer.declare(place, meaning);
    this.context.layout.addColumn(name, meaning, includesCaption);
  }

  private readLabels(section: Placed | undefined) {
    for (const place of entriesOf(section)) {
      const label = readEntry(this.context.doc, place).places[1];
      if (label?.node.width) {
        const name = this.context.name(label);
        const meaning: Meaning = { is: 'column', name, at: label.start, type: UNKNOWN, label: true };
        this.declarer.declare(label, meaning);
        this.context.layout.addLabel(name, meaning);
      }
    }
  }

  // ---- elements of an XMLport

  private readElements(section: Placed | undefined) {
    const { doc, entries } = this.context;
    const nesting = new RecordNesting();
    for (const place of entriesOf(section)) {
      const entry = readEntry(doc, place);
      const [, indent, , , source] = entry.columns;
      const level = Number(indent) || 0;
      const parent = nesting.around(level);
      const sourceType = foldCase(source ?? '');
      if (sourceType === 'table') {
        nesting.enter(level, this.readTableElement(place, entry));
        continue;
      }
      if (sourceType === 'text') {
        this.addTextElement(place, entry);
      }
      entries.set(place.start, { sides: () => ({ left: parent, right: parent }) });
    }
  }

  private readTableElement(place: Placed, { properties }: ObjectEntry): Type | undefined {
    const record = this.addRecord({
      name: properties.get('VariableName'),
      table: properties.get('SourceTable'),
      temporary: properties.get('Temporary'),
      at: place.start,
      scope: 'element',
    });
    const linked = properties.get('LinkTable');
    this.context.entries.set(place.start, {
      element: record,
      sides: () => ({ left: record, right: linked && this.context.recordNamed(linked) }),
    });
    return record;
  }

  private addTextElement(place: Placed, { columns, properties }: ObjectEntry) {
    const name = properties.get('VariableName');
    const variable: Variable = {
      name: name ? this.context.name(name) : unquoted(columns[2] ?? ''),
      type: { kind: 'Text' },
      at: name?.start ?? place.start,
      scope: 'element',
    };
    addVariable(this.context.globals, variable);
    this.declarer.declare(name, { is: 'variable', variable }, variable.type);
  }

  // ---- records

  /** The record of a data item or a table element: named by its own column, or else by its table (OBJ-030, OBJ-040). */
  private addRecord({ name: place, table, temporary, at, scope }: RecordEntry): Type | undefined {
    const { doc, declared, records, globals, namelessRecords } = this.context;
    const id = referencedNumber(doc, table);
    if (!id) {
      return undefined;
    }
    const type: Type = { kind: 'Record', id, ...(isYes(doc, temporary) && { temporary: true }) };
    const name = (place && this.context.name(place)) || this.context.object(type)?.name;
    if (!name) {
      namelessRecords.push(type);
      return type;
    }
    const variable: Variable = { name, type, at: place?.node.width ? place.start : at, scope };
    addVariable(records, variable);
    if (declared.type === 'Query') {
      addVariable(records, { ...variable, name: identifier(name) }); // OBJ-053; code cannot name it
    } else {
      addVariable(globals, variable);
    }
    this.declarer.declare(place, { is: 'variable', variable }, type);
    return type;
  }
}
