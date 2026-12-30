import { DeclarationReader } from './declaration-reader.ts';
import type { CalDocument } from '../document/document.ts';
import { Names } from './names.ts';

export { attributeParts } from './attributes.ts';
export { Names, identifier, unquoted } from './names.ts';
export { moveDown, pack, unpack } from './packed-places.ts';

/** What one object tells the others (OBJ-080). Types are kept as they are written, and read when somebody asks. */
export interface ObjectDeclaration {
  type: string;
  id: number;
  name: string;
  /** Where the name stands: an offset, or line and column in one number when the object is `packed`. */
  at: number;
  packed?: boolean;
  /** The table behind the implicit record: `SourceTable`, `TableNo`; 0 if there is none (OBJ-001, OBJ-002). */
  table: number;
  fields: FieldDeclaration[];
  /** How many fields the primary key of a table has, which is the first of its keys. */
  keyLength?: number;
  functions: FunctionDeclaration[];
  /** The columns of a query (OBJ-050). */
  columns: ColumnDeclaration[];
  obsolete?: ObsoleteState;
  /** Its records are in another system or database, and no part of a transaction here (OBJ-018). */
  isElsewhere?: true;
  /** What declares its parts has syntax errors, so something may be missing here. */
  damaged?: true;
}
/** Objects and fields that are not obsolete have none (OBJ-014). */
export type ObsoleteState = 'Pending' | 'Removed';

export interface FieldDeclaration {
  id: number;
  name: string;
  at: number;
  type: string;
  class: string;
  options: string;
  caption: string;
  /** `CalcFormula`, as it is written. */
  formula?: string;
  /** `TableRelation`, as it is written. */
  relation?: string;
  obsolete?: ObsoleteState;
  isDisabled?: true;
  /** Its caption is made while the program runs (PRP-052). */
  captionClass?: boolean;
}
export interface FunctionDeclaration {
  name: string;
  at: number;
  local: boolean;
  parameters: ParameterDeclaration[];
  returns: string;
  /** Only their names. */
  attributes?: string[];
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

/** For the documents in the editor: after a key nearly every name is known already. */
const editorNames = new Names();

export const declarations = (doc: CalDocument, names = editorNames): ObjectDeclaration[] =>
  new DeclarationReader(doc, names).objects();
