// Writes formulas and relations from the metadata in C/SIDE's notation, and notes which names stand in them.
import type { MetadataTables } from './product/metadata-tables.ts';
import type { XmlElement } from './product/product-xml.ts';

/** Field names must be understood with quotes and without. */
export const FIELD_NOTATIONS = [quoted, (name: string) => name];

function quoted(name: string): string {
  return /^[A-Za-z_]\w*$/.test(name) ? name : `"${name}"`;
}

interface Filter {
  field: string;
  type: string;
  value: string;
  isUpperLimit: boolean;
  isValueFilter: boolean;
}
const filterOf = ({ attributes }: XmlElement): Filter => ({
  field: attributes.FieldID,
  type: attributes.FilterType ?? attributes.ConditionType,
  value: attributes.FilterValue ?? attributes.ConditionValue ?? '',
  isUpperLimit: attributes.OnlyMaxLimit === '1',
  isValueFilter: attributes.ValueIsFilter === '1',
});

/** Writes one property. Names are collected in the order in which they stand in it. */
export class PropertyWriter {
  readonly tableNames: string[] = [];
  readonly fieldNames: string[] = [];
  /** What the binder must find for each field: `table.field`, or why it cannot. */
  readonly meanings: string[] = [];

  private readonly tables: MetadataTables;
  private readonly owner: string;
  private readonly writeField: (name: string) => string;

  constructor(tables: MetadataTables, owner: string, writeField: (name: string) => string) {
    this.tables = tables;
    this.owner = owner;
    this.writeField = writeField;
  }

  calcFormula({ attributes, children }: XmlElement): string {
    const { Table: table, Field: field, FlowType: method, ReverseSign: reverseSign } = attributes;
    const filters = children.find(({ tag }) => tag === 'TableFilters')?.children ?? [];
    const name = this.tables.get(table)?.name ?? `Table${table}`;
    const target = this.target(name, { table, field, filters: filters.map(filterOf) });
    return `${reverseSign === '1' ? '-' : ''}${method}(${target})`;
  }

  tableRelation(relations: XmlElement[]): string {
    return relations.map((relation) => this.relation(relation)).join(' ELSE ');
  }

  private relation({ attributes, children }: XmlElement): string {
    const { TableID: table, FieldID: field, TableName: writtenName } = attributes;
    const conditions = children.filter(({ tag }) => tag === 'Conditions').map(filterOf);
    const filters = children.filter(({ tag }) => tag !== 'Conditions').map(filterOf);
    const condition = conditions.length ? `IF (${this.filters(conditions, this.owner)}) ` : '';
    return condition + this.target(this.tables.get(table)?.name ?? writtenName, { table, field, filters });
  }

  private target(name: string, to: { table: string; field: string | undefined; filters: Filter[] }): string {
    this.tableNames.push(name);
    const field = to.field && to.field !== '0' ? this.tables.get(to.table)?.fields.get(to.field) : undefined;
    if (field) {
      this.fieldNames.push(field);
      this.meanings.push(`${to.table}.${to.field}`);
    }
    const filters = this.filters(to.filters, to.table);
    return `${quoted(name)}${field ? `.${this.writeField(field)}` : ''}${filters ? ` WHERE (${filters})` : ''}`;
  }

  private filters(filters: Filter[], table: string): string {
    return filters.map((filter) => this.filter(filter, table)).join(',');
  }

  private filter({ field, type, value, isUpperLimit, isValueFilter }: Filter, table: string): string {
    const left = this.fieldName(table, field);
    if (type !== 'FIELD') {
      return `${left}=${type}(${value})`;
    }
    const right = this.fieldName(this.owner, value);
    if (isUpperLimit) {
      return `${left}=FIELD(UPPERLIMIT(${right}))`;
    }
    return `${left}=FIELD(${isValueFilter ? `FILTER(${right})` : right})`;
  }

  private fieldName(table: string, field: string): string {
    const name = this.tables.get(table)?.fields.get(field);
    this.fieldNames.push(name ?? `Field${field}`);
    this.meanings.push(this.meaning(table, field));
    return name ?? `Field${field}`;
  }

  private meaning(table: string, field: string): string {
    const known = this.tables.get(table);
    if (!known) {
      return 'unknown';
    }
    return known.fields.has(field) ? `${table}.${field}` : 'no member';
  }
}
