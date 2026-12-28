import { type ObjectDeclaration, Names, declarations, pack } from './declarations.ts';
import { CalDocument } from './document.ts';
import { type Encoding, decode, detectEncoding } from './encoding.ts';
import {
  type LargeFile,
  type LargeFileOptions,
  type ObjectText,
  type Reader,
  type Section,
  objectTexts,
} from './large-file.ts';
import { Lines } from './lines.ts';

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

// The server still calls these two with a row of arguments instead of `LargeFile` and `LargeFileOptions`.
export function largeDeclarations(
  size: number,
  read: Reader,
  configured?: Encoding,
  names?: Names,
  window?: number,
  section?: Section,
): Generator<ObjectDeclaration> {
  return largeFileDeclarations({ size, read, configured }, names, { window, section });
}
export function largeTexts(
  size: number,
  read: Reader,
  configured?: Encoding,
  window?: number,
  section?: Section,
): Generator<ObjectText> {
  return objectTexts({ size, read, configured }, { window, section });
}
