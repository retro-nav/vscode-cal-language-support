import { pathToFileURL } from 'node:url';
import type { Location } from 'vscode-languageserver/node';
import { unpack } from '@cal/core';

/** A name and where it stands: line and column in one number, or an offset where the text is at hand. */
export interface NamedPlace {
  name: string;
  at: number;
}

export const uriOf = (file: string) => (/^[A-Za-z][\w+.-]+:/.test(file) ? file : pathToFileURL(file).href);

/** Where a name of an indexed object stands. */
export function locationOf({ file }: { file: string }, { at, name }: NamedPlace): Location {
  const start = unpack(at);
  return { uri: uriOf(file), range: { start, end: { line: start.line, character: start.character + name.length } } };
}
