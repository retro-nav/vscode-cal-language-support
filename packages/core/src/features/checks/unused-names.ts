import { type CalDocument, type Placed, childrenOf } from '../../document/document.ts';
import { firstOfKind, propertyParts } from '../../document/place-queries.ts';
import type { Binding, Variable } from '../../meaning/binding/binding.ts';
import { hiddenBy } from '../../meaning/binding/call-forms.ts';
import type { Piece } from '../../meaning/meanings.ts';
import { foldCase } from '../../platform/platform.ts';
import { SyntaxKind } from '../../syntax/kinds.ts';
import type { CodeProblem } from './code-problem.ts';
import { attributesOf } from './routine-problems.ts';
import type { Routine, Routines } from './routines.ts';

export type UnusedNameCode = 'unused-variable' | 'unused-parameter';

/** The platform calls them, by these names (DCL-032). */
const RESERVED_FUNCTIONS = ['onbeforetestrun', 'onaftertestrun'];
/** These say nothing about who calls a function. */
const PLAIN_ATTRIBUTES = ['external', 'internal', 'tryfunction', 'normal'];
/** Up to NAV 2017 the platform calls functions of codeunit 1. */
const OBJECT_OF_THE_PLATFORM = /^OBJECT\s+\[?\s*Codeunit\s+1\s/i;

/** Local variables and parameters that nothing in their function names (SEM-090, SEM-091). */
export function* unusedNames(
  doc: CalDocument,
  { declared, code }: Piece,
  routines: Routines,
): Generator<CodeProblem<UnusedNameCode>> {
  for (const { meaning, start, end } of declared) {
    if (meaning.is !== 'variable' || !['local', 'parameter'].includes(meaning.variable.scope)) {
      continue;
    }
    const { variable } = meaning;
    const around = code.find(({ locals }) => locals.get(foldCase(variable.name)) === variable);
    if (!around || around.names.some((name) => mayMean(doc, name, variable))) {
      continue;
    }
    const routine = routines.around(around.place.start);
    if (!routine) {
      continue;
    }
    if (variable.scope === 'local') {
      yield { code: 'unused-variable', start, end };
    } else if (variable.type.kind !== 'Notification' && !hasGivenParameters(doc, routine)) {
      yield { code: 'unused-parameter', start, end };
    }
  }
}

/** In doubt it counts as a use (RES-033). Only what stands behind a dot, or as a field in a call, is certainly something else. */
function mayMean(doc: CalDocument, name: Binding, variable: Variable): boolean {
  const meanings = [name, ...hiddenBy(name)].map(({ meaning }) => meaning);
  if (meanings.some((meaning) => meaning.is === 'variable' && meaning.variable === variable)) {
    return true;
  }
  const isOther = (name.reason === 'member' || name.reason === 'argument') && name.meaning.is !== 'unknown';
  const written = doc.text.slice(name.start, name.end).replace(/^"|"$/g, '');
  return !isOther && foldCase(written) === foldCase(variable.name);
}

/** Somebody else decides which parameters the function has, so that it need not use them all (DCL-032). */
function hasGivenParameters(doc: CalDocument, { place, object }: Routine): boolean {
  if (place.node.kind !== SyntaxKind.Function) {
    return true;
  }
  const name = firstOfKind(place, SyntaxKind.Ident);
  const isReserved = name !== undefined && RESERVED_FUNCTIONS.includes(foldCase(doc.slice(name)));
  const isCalledByPlatform = attributesOf(doc, place).some((attribute) => !PLAIN_ATTRIBUTES.includes(attribute));
  return isReserved || isCalledByPlatform || hasSubtype(doc, object) || OBJECT_OF_THE_PLATFORM.test(doc.slice(object));
}

/** A codeunit for tests, upgrades or the like. */
function hasSubtype(doc: CalDocument, object: Placed): boolean {
  return [...childrenOf(object)]
    .filter(({ node }) => node.kind === SyntaxKind.Section)
    .flatMap((section) => [...childrenOf(section)])
    .filter(({ node }) => node.kind === SyntaxKind.Property)
    .some((property) => {
      const { name, content } = propertyParts(property);
      return (
        foldCase(doc.slice(name)) === 'subtype' && content !== undefined && foldCase(doc.slice(content)) !== 'normal'
      );
    });
}
