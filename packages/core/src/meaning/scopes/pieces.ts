import type { Binding, Scope } from '../binding/binding.ts';
import type { Placed } from '../../document/document.ts';
import type { Sides } from '../binding/values.ts';

/** A piece of code, or an expression in a property, and what it can see; or another value, and the tables its names belong to. */
export type Unit = { place: Placed; scope: Scope } | { place: Placed; property: string; sides: Sides };

/** The pieces that hold names, and the names that are declared beside them. */
export interface Pieces {
  units: Unit[];
  declared: Binding[];
}

/** A function, or a field of a table. An object may have thousands, and only what somebody asks about is read. */
export interface Routine {
  place: Placed;
  read(): Pieces;
}

/** All of one object: what stands outside its functions, and these. */
export interface Units extends Pieces {
  routines: Routine[];
}

export function routineReadOnce(place: Placed, read: () => Pieces): Routine {
  let known: Pieces | undefined;
  return {
    place,
    read() {
      known ??= read();
      return known;
    },
  };
}
