import type { Binding } from './binding.ts';
import { OBJECT_WORDS } from './introducing-words.ts';
import { unquoted } from '../../declarations/names.ts';
import { type PlatformFunction, platformMethod } from '../../platform/platform.ts';
import type { Type } from '../../platform/types.ts';
import { foldCase } from '../../text/fold-case.ts';

/** A platform function whose arguments are read. */
export interface Call {
  called?: Binding;
  function?: PlatformFunction;
  /** The function it would be if the receiver, which nobody knows, were a record: `Ghost.SETRANGE("No.")` (RES-004). */
  guess?: PlatformFunction;
  receiver?: Type;
}

export function callOf(last: Binding | undefined, receiver: Type | undefined, text: string): Call {
  const meaning = last?.meaning;
  if (meaning?.is === 'platform function') {
    return { called: last, function: meaning.function, receiver };
  }
  if (last && meaning?.is === 'unknown' && !receiver?.kind) {
    const guess = platformMethod('Record', unquoted(text.slice(last.start, last.end)));
    return { called: last, guess, receiver };
  }
  return { called: last, receiver };
}

/** Does the function take a field by name there (EXP-030)? */
export function takesFieldAt(call: Call, index: number): boolean {
  const parameters = (call.function ?? call.guess)?.signatures[0]?.params ?? [];
  const parameter = parameters.at(Math.min(index, parameters.length - 1));
  if (!parameter) {
    return false;
  }
  const isField = parameter.type === 'Field' || (call.receiver?.kind === 'Query' && parameter.name === 'Column'); // EXP-033
  // The second field of COPYFILTER belongs to the surrounding code (EXP-032); the catalog writes it `ToRecord.ToField`.
  const isOfReceiver = !parameter.name.includes('.');
  return isField && isOfReceiver && (index < parameters.length || parameter.repeats === true);
}

/** The type of the object whose number is the first argument. */
export function openedObjectType(called: PlatformFunction | undefined): string | undefined {
  if (called?.form === 'static') {
    return OBJECT_WORDS[foldCase(called.owners[0])];
  }
  return called?.name === 'OPEN' && called.owners[0] === 'RecordRef' ? 'Table' : undefined;
}
