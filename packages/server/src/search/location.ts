import type { Location } from 'vscode-languageserver/node';
import { unpack } from '@cal/core';
import { type Use, uriOf } from '@cal/workspace';

/** A name and where it stands: line and column in one number, or an offset where the text is at hand. */
export interface NamedPlace {
  name: string;
  at: number;
}

/** Where a use stands. */
export const rangeOf = ({
  line,
  character,
  length,
}: Pick<Use, 'line' | 'character' | 'length'>): Location['range'] => ({
  start: { line, character },
  end: { line, character: character + length },
});

/** Where a name of an indexed object stands. */
export function locationOf({ file }: { file: string }, { at, name }: NamedPlace): Location {
  const start = unpack(at);
  return { uri: uriOf(file), range: { start, end: { line: start.line, character: start.character + name.length } } };
}
