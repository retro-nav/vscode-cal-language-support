import type { Workspace } from './binding.ts';
import type {
  ColumnDeclaration,
  FieldDeclaration,
  FunctionDeclaration,
  ObjectDeclaration,
} from '../../declarations/declarations.ts';
import { systemTable, systemTableNamed } from '../../platform/platform.ts';
import { OBJECT_KINDS, type Type } from '../../platform/types.ts';
import { foldCase } from '../../text/fold-case.ts';

/** The type of a variable by which code reaches such an object: `Table` → `Record`. */
export const kindOfObject = (objectType: string) => (objectType === 'Table' ? 'Record' : objectType);

/** What an object declares, by name; the first of a name counts. */
interface DeclaredNames {
  fields: Map<string, FieldDeclaration>;
  functions: Map<string, FunctionDeclaration>;
  columns: Map<string, ColumnDeclaration>;
}
const namesOfObjects = new WeakMap<ObjectDeclaration, DeclaredNames>();

export function declaredNamesOf(object: ObjectDeclaration): DeclaredNames {
  const known = namesOfObjects.get(object);
  if (known) {
    return known;
  }
  const names = {
    fields: byName(object.fields),
    functions: byName(object.functions),
    columns: byName(object.columns),
  };
  namesOfObjects.set(object, names);
  return names;
}

function byName<T extends { name: string }>(declarations: T[]): Map<string, T> {
  const found = new Map<string, T>();
  for (const declaration of declarations) {
    const key = foldCase(declaration.name);
    if (!found.has(key)) {
      found.set(key, declaration);
    }
  }
  return found;
}

/** The object that a type names. The text that is open is newer than the index. */
export function findObject(workspace: Workspace, self: ObjectDeclaration, type: Type): ObjectDeclaration | undefined {
  const objectType = OBJECT_KINDS[foldCase(type.kind)];
  if (!objectType) {
    return undefined;
  }
  const isTable = objectType === 'Table';
  const isOwnType = objectType === self.type;
  if (isOwnType && type.id === self.id) {
    return self;
  }
  if (type.id !== undefined) {
    return workspace.object(objectType, type.id) ?? (isTable ? systemTable(type.id) : undefined);
  }
  if (type.object === undefined) {
    return undefined;
  }
  if (isOwnType && foldCase(type.object) === foldCase(self.name)) {
    return self;
  }
  return workspace.named(objectType, type.object) ?? (isTable ? systemTableNamed(type.object) : undefined);
}
