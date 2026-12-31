import type { Placed } from '../../../document/document.ts';
import type { Binding } from '../../../meaning/binding/binding.ts';
import { type ExpressionTypes, partsOf } from '../../../meaning/typing/expression-types.ts';
import { SyntaxKind } from '../../../syntax/kinds.ts';

type OfPlatform = Binding & { meaning: Extract<Binding['meaning'], { is: 'platform function' }> };

/** `Rec.FINDSET(TRUE)`, or `COMMIT` without anything around it. */
export interface PlatformCall {
  called: OfPlatform;
  /** The name of the function, and in front of it what it is called on. */
  path: Placed[];
  /** The arguments with their parentheses; missing where none stand there. */
  list?: Placed;
}

/** Undefined when nobody knows for certain that a function of the platform is called here. */
export function platformCallAt(place: Placed, types: ExpressionTypes): PlatformCall | undefined {
  const isBare = place.node.kind === SyntaxKind.Ident;
  if (!isBare && place.node.kind !== SyntaxKind.Postfix) {
    return undefined;
  }
  const parts = isBare ? [place] : partsOf(place);
  const last = parts[parts.length - 1];
  const list = last.node.kind === SyntaxKind.Arguments ? last : undefined;
  const path = list ? parts.slice(0, -1) : parts;
  const named = path[path.length - 1];
  const called = named && types.certain(named);
  return called && isOfPlatform(called) ? { called, path, list } : undefined;
}

const isOfPlatform = (binding: Binding): binding is OfPlatform => binding.meaning.is === 'platform function';
