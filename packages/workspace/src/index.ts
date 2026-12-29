// The objects of a folder, and the search in them, for whoever needs them: the server of the editor, or a program on the command line.
export { LARGE_FILE_BYTES, withFile } from './files/disk.ts';
export { fileOf, foldersAround, normalized } from './files/paths.ts';
export { readSource } from './files/source.ts';
export type { Found, FoundFunction } from './index/object-lookup.ts';
export { Index } from './index/workspace-index.ts';
export type { Uses } from './search/seeker.ts';
export * from './search/use-flags.ts';
export {
  type CountsByFile,
  type Search,
  type SearchControl,
  type SearchedIndex,
  findUsesInFiles,
} from './search/uses.ts';
export { SLICE_MS } from './time-slice.ts';
