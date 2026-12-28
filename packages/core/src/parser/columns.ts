/** Number of positional columns before the properties of an entry (FMT-041). */
export const COLUMNS: Record<string, number> = {
  FIELDS: 4,
  KEYS: 2,
  FIELDGROUPS: 3,
  CONTROLS: 3,
  ACTIONS: 3,
  DATASET: 4,
  LABELS: 2,
  ELEMENTS: 5,
  MENUNODES: 2,
  EVENTS: 2,
};
/** The elements of a query have fewer columns than those of an XMLport. */
export const QUERY_COLUMNS = 4;

/** What a part of the file needs to know about its surroundings, to be read again on its own. */
export interface Context {
  section: string;
  isQuery: boolean;
  inEntry: boolean;
}

export const columnCount = ({ section, isQuery }: Context): number =>
  isQuery && section === 'ELEMENTS' ? QUERY_COLUMNS : COLUMNS[section];
