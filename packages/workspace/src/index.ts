// The objects of a folder, and the search in them, for whoever needs them: the server of the editor, or a program on the command line.
export { LARGE_FILE_BYTES, isFolder, withFile } from './files/disk.ts';
export { type NamedFile, fileNamed } from './files/named-file.ts';
export { fileOf, foldersAround, isInside, normalized } from './files/paths.ts';
export { type FileChoice, ProjectFiles, everyFile } from './files/project-files.ts';
export { readSource } from './files/source.ts';
export type { Found, FoundFunction } from './index/object-lookup.ts';
export { Index } from './index/workspace-index.ts';
export {
  type CheckOptions,
  type CheckResult,
  type FileFindings,
  type Finding,
  type PlacedThing,
  checkFiles,
} from './checking/check-files.ts';
export {
  type BaselineChange,
  NotAbleToCheck,
  type Project,
  changedBaseline,
  folderAt,
  readProject,
  writeBaseline,
} from './project/project.ts';
export {
  CHANGED,
  type CheckPrograms,
  type FoundInProject,
  type UnusedInProject,
  type Wanted,
  isAsRead,
  searchProject,
  withUnused,
} from './project/project-search.ts';
export type { WorkControl } from './jobs/file-work.ts';
export type { Uses } from './search/seeker.ts';
export * from './search/use-flags.ts';
export {
  type CountsByFile,
  type Search,
  type SearchedIndex,
  findUsesInFiles,
} from './search/uses.ts';
export { SLICE_MS } from './time-slice.ts';
