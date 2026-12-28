import { hasMetadata, metadataOf, numbersOf } from './cronus.ts';

const metadataOfQueries = () => numbersOf('query').map((query) => metadataOf(`query-${query}`));

/** `<DataItemTable>`, or a column with its name and the number of its field. */
const TABLE_OR_COLUMN = /<DataItemTable>(\d+)|<QueryColumn>\s*<ID>\d+<\/ID>\s*<Name>([^<]*)<\/Name>\s*<FieldNo>(\d+)/g;

/** Names of query columns that are made from a field with other signs than letters and digits (OBJ-053). */
export function countColumnsNamedByField(): number {
  let count = 0;
  for (const query of metadataOfQueries()) {
    let table = '';
    for (const [, newTable, column, field] of query.matchAll(TABLE_OR_COLUMN)) {
      if (newTable) {
        table = newTable;
      } else if (isMadeFrom(column, fieldName(table, field))) {
        count++;
      }
    }
  }
  return count;
}
function fieldName(table: string, number: string): string {
  const object = `table-${table}`;
  const metadata = hasMetadata(object) ? metadataOf(object) : '';
  const name = new RegExp(`<Field ID="${number}"[^>]* Name="([^"]*)"`).exec(metadata)?.[1] ?? '';
  return name.replace(/&\w+;/g, '&');
}
const isMadeFrom = (column: string, field: string) =>
  /[^A-Za-z0-9]/.test(field) && field.replace(/[^A-Za-z0-9]+/g, '_').replace(/_$/, '') === column;

/** Columns that count (OBJ-053). */
export function countCountingColumns(): { unnamed: number; withField: number } {
  const columns = metadataOfQueries()
    .flatMap((query) => [...query.matchAll(/<QueryColumn>[\s\S]*?<\/QueryColumn>/g)])
    .map(([column]) => column)
    .filter((column) => /<TotalingMethod>Count</.test(column));
  return {
    unnamed: columns.filter((column) => /<Name>Count_</.test(column)).length,
    withField: columns.filter((column) => /<FieldNo>[1-9]/.test(column)).length,
  };
}

/** A `ColumnFilter` that is stored with the number of a column (PRP-021). */
export const hasNumberedColumnFilter = (): boolean =>
  metadataOfQueries().some((query) => /<ColumnFilter>[\s\S]*?<ColumnID>\d+<\/ColumnID>\s*<\/ColumnFilter>/.test(query));
