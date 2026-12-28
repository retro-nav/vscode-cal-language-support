import { type ObjectDeclaration, Names, declarations, pack } from '../declarations/declarations.ts';
import { CalDocument } from '../document/document.ts';
import { type Encoding, decode, detectEncoding } from './encoding.ts';
import { type LargeFile, type LargeFileOptions, objectTexts } from './large-file.ts';
import { Lines } from '../text/lines.ts';

export { type LargeFile, type LargeFileOptions, type ObjectText, type Section, objectTexts } from './large-file.ts';

/** What a file declares, with places that need no text. */
export function fileDeclarations(bytes: Uint8Array, configured?: Encoding, names = new Names()): ObjectDeclaration[] {
  const text = decode(bytes, detectEncoding(bytes, configured).encoding);
  return pack(declarations(CalDocument.declarations(text), names), new Lines(text));
}
/** The same for a file that is too large to be read at once. Places are those in the whole file. */
export function* largeFileDeclarations(
  file: LargeFile,
  names = new Names(),
  options: LargeFileOptions = {},
): Generator<ObjectDeclaration> {
  for (const { text, lines, line } of objectTexts(file, options)) {
    yield* pack(declarations(CalDocument.declarations(text), names), lines, line);
  }
}
