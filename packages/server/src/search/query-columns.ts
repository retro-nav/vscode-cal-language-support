import { type CalDocument, declarations, foldCase } from '@cal/core';

export interface RenamedColumn {
  query: number;
  from: string;
  to: string;
}

/** The first column of a query that is called after a field, and so gets another name with it (OBJ-053). */
export function firstRenamedColumn(before: CalDocument, after: CalDocument): RenamedColumn | undefined {
  const now = declarations(after);
  for (const [i, { type, id, columns }] of declarations(before).entries()) {
    if (type !== 'Query') {
      continue;
    }
    for (const [j, { name: from }] of columns.entries()) {
      const to = now[i]?.columns[j]?.name ?? '';
      if (foldCase(from) !== foldCase(to)) {
        return { query: id, from, to };
      }
    }
  }
  return undefined;
}
