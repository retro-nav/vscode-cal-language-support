import { findObject } from './object-lookup.ts';
import { type ObjectDeclaration, unquoted } from '../../declarations/declarations.ts';
import { foldCase } from '../../text/fold-case.ts';
import { matchLength } from '../../text/text-match.ts';
import { OBJECT_KINDS, type Type, typeOf } from '../../platform/types.ts';
import type { Meaning, Workspace } from './binding.ts';

export { type Sides, ValueBinder, type Wanted, namesField, objectTypeOf } from './value-binder.ts';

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
  const kind = reference && OBJECT_KINDS[foldCase(reference[1])];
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
