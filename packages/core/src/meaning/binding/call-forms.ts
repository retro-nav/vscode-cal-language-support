import type { Binding, Bound, Meaning, Reason } from './binding.ts';

/** How many arguments one form of a function takes. */
export interface ArgumentCount {
  least: number;
  most: number;
}

/** The forms of a function; none for everything else. The user's functions have no optional parameters. */
export function formsOf(meaning: Meaning): ArgumentCount[] {
  switch (meaning.is) {
    case 'function': {
      const { length } = meaning.function.parameters;
      return [{ least: length, most: length }];
    }
    case 'platform function':
      return meaning.function.signatures.map(({ params }) => ({
        least: params.filter((parameter) => !parameter.optional).length,
        most: params.some((parameter) => parameter.repeats) ? Number.POSITIVE_INFINITY : params.length,
      }));
    default:
      return [];
  }
}

export const takes = (meaning: Meaning, given: number): boolean =>
  formsOf(meaning).some(({ least, most }) => given >= least && given <= most);

/** A name as it is called, or assigned to. */
type Called = Bound & Pick<Binding, 'arguments' | 'writes'>;

/** How many values a call passes. Assigning passes one (EXP-026). */
export const passedTo = ({ arguments: given, writes }: Pick<Binding, 'arguments' | 'writes'>): number =>
  given ?? (writes ? 1 : 0);

export const isFunction = ({ is }: Meaning): boolean => is === 'function' || is === 'platform function';

/** What the name would mean otherwise, the nearest first. */
export function hiddenBy(meant: Bound): Bound[] {
  const hidden: Bound[] = [];
  for (let next = meant.hides; next; next = next.hides) {
    hidden.push(next);
  }
  return hidden;
}

/** The platform's function is called where the number of arguments fits only that one (RES-002). */
export function chosenByArguments(meant: Bound, given: number): Bound {
  if (meant.meaning.is !== 'function' || takes(meant.meaning, given)) {
    return meant;
  }
  const fitting = hiddenBy(meant).find(({ meaning }) => isFunction(meaning) && takes(meaning, given));
  return fitting?.meaning.is === 'platform function' ? { ...fitting, unsure: meant.unsure ?? fitting.unsure } : meant;
}

/** Nobody has shown which of two names wins (OQ-14, OQ-18, OQ-20, OQ-23). */
export function unproven(binding: Called): boolean {
  const { meaning, reason, hides } = binding;
  if (!hides) {
    return false;
  }
  if (isFunction(meaning)) {
    return isOtherFunctionPossible(binding) || isOrderOpen(reason, hides.reason);
  }
  if (hides.meaning.is === 'platform function') {
    const isOwnVariable = reason === 'local' || reason === 'global';
    if (reason === 'member' || (binding.arguments !== undefined && !isOwnVariable)) {
      return true;
    }
  }
  return isOrderOpen(reason, hides.reason);
}

const isOrderOpen = (reason: Reason, hidden: Reason): boolean =>
  (reason === 'with' && hidden === 'local') || (reason === 'implicit record' && hidden === 'global');

/** RES-002 */
function isOtherFunctionPossible(binding: Called): boolean {
  const given = passedTo(binding);
  if (!takes(binding.meaning, given)) {
    return hiddenBy(binding).some(({ meaning }) => takes(meaning, given));
  }
  const hidden = binding.hides?.meaning;
  const isOverPlatform = binding.meaning.is === 'function' && hidden?.is === 'platform function';
  return isOverPlatform && hidden.owner !== 'Record' && takes(hidden, given);
}

/** Every scope that could hold the name was seen, and so was all of what it names. */
export const isSeenWhole = ({ unsure, mayDiffer }: Bound): boolean => !unsure && !mayDiffer;

/** Something else of this name may be meant: a scope could not be seen (RES-004), or the order is not proven (OQ-14). */
export const mayMeanAnother = (binding: Called): boolean => binding.unsure !== undefined || unproven(binding);

/** Only then may a check say something (SEM-100). */
export const isCertain = (binding: Called): boolean => isSeenWhole(binding) && !unproven(binding);
