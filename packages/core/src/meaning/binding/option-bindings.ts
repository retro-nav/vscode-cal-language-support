import { type Binding, type Meaning, bound } from './binder.ts';
import { unquoted } from '../../declarations/declarations.ts';
import { foldCase } from '../../platform/platform.ts';
import type { Type } from '../../platform/types.ts';

/** Text between the signs of a filter. */
const BETWEEN_SIGNS = /\.\.|[|<>=()]|((?:(?!\.\.)[^|<>=()])+)/g;

/** The members of an option in a constant or a filter that is written at `start`: `Order|Invoice` (PRP-055). */
export function optionBindings(written: string, start: number, type: Type, of?: Meaning): Binding[] {
  const members = type.options ?? [];
  const names = members.map((member) => foldCase(member.trim()));
  const found: Binding[] = [];
  const put = (ordinal: number, from: number, to: number) => {
    const meaning: Meaning = { is: 'option', name: members[ordinal], ordinal, of };
    found.push({ ...bound(meaning, 'member', type), start: start + from, end: start + to });
  };
  /** Puts the member that is written as `part`, if there is one. */
  const bind = (part: string, at: number): boolean => {
    const name = part.replace(/^ +| +$/g, '');
    const ordinal = name ? names.indexOf(foldCase(unquoted(name))) : -1;
    if (ordinal < 0) {
      return false;
    }
    const from = at + part.indexOf(name);
    put(ordinal, from, from + name.length);
    return true;
  };

  const blank = names.indexOf('');
  if (!written.trim() && blank >= 0) {
    put(blank, 0, written.length);
    return found;
  }
  if (bind(written, 0)) {
    return found;
  }
  for (const part of written.matchAll(BETWEEN_SIGNS)) {
    // A name may hold `&` itself: `Sail & Oar`.
    if (part[1] && !bind(part[0], part.index)) {
      for (const piece of part[0].matchAll(/[^&]+/g)) {
        bind(piece[0], part.index + piece.index);
      }
    }
  }
  return found;
}
