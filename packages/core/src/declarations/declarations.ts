import { DeclarationReader } from './declaration-reader.ts';
import type { CalDocument } from '../document/document.ts';
import { Names } from './names.ts';
import type { ObjectDeclaration } from './object-declaration.ts';

export { attributeParts } from './attributes.ts';
export { Names, identifier, unquoted } from './names.ts';
export * from './object-declaration.ts';
export { moveDown, pack, unpack } from './packed-places.ts';

/** For the documents in the editor: after a key nearly every name is known already. */
const editorNames = new Names();

export const declarations = (doc: CalDocument, names = editorNames): ObjectDeclaration[] =>
  new DeclarationReader(doc, names).objects();
