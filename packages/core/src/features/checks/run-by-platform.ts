import type { CalDocument, Placed } from '../../document/document.ts';
import { firstOfKind } from '../../document/place-queries.ts';
import { foldCase } from '../../platform/platform.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import { objectProperty } from './object-properties.ts';
import { attributesOf } from './routine-problems.ts';
import type { Routine } from './routines.ts';

/** The platform calls them, by these names (DCL-032). */
const RESERVED_FUNCTIONS = ['onbeforetestrun', 'onaftertestrun'];
/** These say nothing about who calls a function. */
const PLAIN_ATTRIBUTES = ['external', 'internal', 'tryfunction', 'normal'];
/** Up to NAV 2017 the platform calls functions of codeunit 1. */
const OBJECT_OF_THE_PLATFORM = /^OBJECT\s+\[?\s*Codeunit\s+1\s/i;

/** The platform may run it although no code names it (DCL-032). */
export function isRunByPlatform(doc: CalDocument, { place, object }: Pick<Routine, 'place' | 'object'>): boolean {
  if (place.node.kind !== SyntaxKind.Function) {
    return true;
  }
  const name = firstOfKind(place, SyntaxKind.Ident);
  const isReserved = name !== undefined && RESERVED_FUNCTIONS.includes(foldCase(doc.slice(name)));
  const hasTellingAttribute = attributesOf(doc, place).some((attribute) => !PLAIN_ATTRIBUTES.includes(attribute));
  return isReserved || hasTellingAttribute || isObjectRunByPlatform(doc, object);
}

/** It is asked for every function of an object, and there may be thousands. */
const knownObjects = new WeakMap<Placed, boolean>();

/** A codeunit that the platform runs by itself, so it may call every function in it. */
export function isObjectRunByPlatform(doc: CalDocument, object: Placed): boolean {
  const known = knownObjects.get(object);
  if (known !== undefined) {
    return known;
  }
  const isRun = hasSubtype(doc, object) || OBJECT_OF_THE_PLATFORM.test(doc.slice(object));
  knownObjects.set(object, isRun);
  return isRun;
}

/** A codeunit for tests, upgrades or the like. */
function hasSubtype(doc: CalDocument, object: Placed): boolean {
  const subtype = objectProperty(doc, object, 'Subtype');
  return subtype !== undefined && foldCase(subtype) !== 'normal';
}
