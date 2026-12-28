import { type Binding, type Meaning, type Workspace, findObject } from './binder.ts';
import { type ObjectDeclaration, unquoted } from './declarations.ts';
import type { Placed } from './document.ts';
import { fold } from './platform.ts';
import { matchLength } from './text-match.ts';
import { OBJECT_KINDS, type Type, typeOf } from './types.ts';
import { type Sides, ValueBinder, type Wanted } from './value-binder.ts';

export { type Sides, type Wanted, namesField, objectWord } from './value-binder.ts';

/** The meaning of the names in one property value that is not code. */
export function valueBindings(
  workspace: Workspace,
  text: string,
  value: Placed,
  property: string,
  sides: Sides,
  wanted?: Wanted,
): Binding[] {
  return new ValueBinder({ workspace, text, property, sides, wanted }).bind(value);
}

const TYPE_PREFIX = /^(?:ARRAY\s*\[[^\]]*\]\s*OF\s+)?(?:TEMPORARY\s+)?/i;
const OBJECT_TYPE = /^([A-Za-z]+)\s+(\d+|"[^"]*")/;

/** What a type in a declaration names: `Record 18`. `at` and `end` are places in what was written. */
export function typeMeaning(
  workspace: Workspace,
  self: ObjectDeclaration,
  written: string,
): { at: number; end: number; meaning: Meaning; type: Type } | undefined {
  const at = matchLength(TYPE_PREFIX, written);
  const reference = OBJECT_TYPE.exec(written.slice(at));
  const kind = reference && OBJECT_KINDS[fold(reference[1])];
  if (!kind) {
    return undefined;
  }
  const type = typeOf(written.replace(/\s+/g, ' '));
  const object = findObject(workspace, self, type);
  return {
    at,
    end: at + reference[0].length,
    type,
    meaning: {
      is: 'object',
      type: kind,
      object,
      name: object?.name ?? unquoted(reference[2]),
      id: type.id ?? object?.id,
    },
  };
}
