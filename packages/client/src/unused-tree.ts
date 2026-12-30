import type { ListedThing } from '@cal/server/protocol';
import { type Branch, type UnusedFilter, branchOf } from './unused-filter.ts';

/** One object in one branch: itself, if nothing uses it, and what in it nothing uses. */
export interface UnusedObject {
  branch: Branch;
  object: ListedThing['object'];
  self?: ListedThing;
  parts: ListedThing[];
}
export interface UnusedBranch {
  branch: Branch;
  count: number;
  objects: UnusedObject[];
}

const BRANCHES: readonly Branch[] = ['unnamed', 'named', 'kept'];

/** State, then object, then field or function. Branches without anything are left out. */
export function treeOf(things: readonly ListedThing[], isShown: UnusedFilter): UnusedBranch[] {
  const shown = Map.groupBy(things.filter(isShown), branchOf);
  return BRANCHES.flatMap((branch) => {
    const items = shown.get(branch) ?? [];
    return items.length ? [{ branch, count: items.length, objects: objectsOf(items, branch) }] : [];
  });
}

function objectsOf(items: readonly ListedThing[], branch: Branch): UnusedObject[] {
  // Two files may hold the same object.
  const byObject = Map.groupBy(items, ({ object: { type, id }, file }) => `${type} ${id} ${file}`);
  return [...byObject.values()]
    .map((all) => ({
      branch,
      object: all[0].object,
      self: all.find(({ kind }) => kind === 'object'),
      parts: all.filter(({ kind }) => kind !== 'object'),
    }))
    .sort((a, b) => a.object.type.localeCompare(b.object.type) || a.object.id - b.object.id);
}
