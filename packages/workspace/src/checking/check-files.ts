import { type CheckSettings, ProjectUses, type Unused, compareTexts } from '@cal/core';
import { hasObjectBelow } from '../files/disk.ts';
import { isGone } from '../files/stamps.ts';
import type { Index } from '../index/workspace-index.ts';
import { type WorkControl, type WorkDone, workOnFiles } from '../jobs/file-work.ts';
import type { Check } from './checker.ts';
import type { FileFindings, Finding, PlacedThing } from './findings.ts';

export type { FileFindings, Finding, PlacedThing } from './findings.ts';

export interface CheckOptions {
  /** The text of open documents, as it is at the beginning. */
  open?: ReadonlyMap<string, string>;
  /** What the project says; without rules no code rule counts. */
  settings?: CheckSettings;
  /** False: without what depends on the meaning of names, because only `uses` are wanted. */
  problems?: boolean;
  /** Also find what nothing uses. */
  uses?: boolean;
}
export interface CheckResult {
  /** In the order of the paths, and in each file from top to bottom. */
  files: FileFindings[];
  /** Files and folders that could not be checked, or not all of them, and why. */
  failed: ReadonlyMap<string, string>;
  /** Where it is asked for, and every file could be read (RES-033). */
  unused?: Unused<PlacedThing>[];
}

/** Everything that the editor would show in the files of the workspace, but for what is only unused or old in objects of others. Every file has to be read before. */
export async function checkFiles(
  index: Index,
  program: string,
  { open = new Map(), settings = {}, problems = true, uses }: CheckOptions,
  control: WorkControl,
): Promise<CheckResult> {
  if (!(await index.ready())) {
    throw new Error('not every file is read, so an object may exist twice without anybody knowing (SEM-100)');
  }
  const { found, failed } = await workOnFiles<Check, FileFindings>({
    program,
    files: index,
    objects: index,
    wanted: { open },
    order: { settings, problems, uses },
    control,
  });
  for (const [path, reason] of notRead(index)) {
    if (!open.has(path)) {
      failed.set(path, reason);
    }
  }
  const byFile = new Map<string, Finding[]>();
  for (const { item, firstLine } of found) {
    const findings = byFile.get(item.file) ?? [];
    for (const { line, endLine, ...rest } of item.findings) {
      findings.push({ ...rest, line: firstLine + line, endLine: firstLine + endLine });
    }
    byFile.set(item.file, findings);
    if (item.failure) {
      failed.set(item.file, item.failure);
    }
  }
  // A file that vanished meanwhile is no failure, but it may have used anything.
  const seen = new Set(found.map(({ item }) => item.file));
  const isWhole = !failed.size && !control.stopped() && index.paths().every((path) => seen.has(path));
  const files = [...byFile]
    .filter(([, findings]) => findings.length)
    .map(([file, findings]) => ({ file, findings: findings.sort(inText) }));
  return {
    files: files.sort((a, b) => compareTexts(a.file, b.file)),
    failed,
    ...(uses && isWhole && { unused: unusedIn(found, index) }),
  };
}

function unusedIn(found: WorkDone<FileFindings>['found'], index: Index): Unused<PlacedThing>[] {
  const project = new ProjectUses<PlacedThing>((object) => index.isAmbiguous(object));
  for (const { item, firstLine } of found) {
    for (const { declared, ...rest } of item.uses ?? []) {
      project.add({ ...rest, declared: declared.map((thing) => ({ ...thing, line: firstLine + thing.line })) });
    }
  }
  return [...project.unused()];
}

/** Files that the index does not have, although they are or may be C/AL, and why. */
function* notRead(index: Index): Generator<[path: string, reason: string]> {
  for (const path of index.unread()) {
    yield [path, 'it could not be read'];
  }
  for (const path of index.others()) {
    const reason = whyNotCal(path);
    if (reason) {
      yield [path, reason];
    }
  }
}

/** Undefined for a file that has nothing to do with C/AL. */
export function whyNotCal(path: string): string | undefined {
  try {
    return hasObjectBelow(path) ? 'something stands before its first object, so it does not count as C/AL' : undefined;
  } catch (error) {
    if (isGone(error)) {
      return undefined;
    }
    return `it could not be read: ${(error as Error).message}`;
  }
}

/** From top to bottom. */
export const inText = (a: Finding, b: Finding) =>
  a.line - b.line || a.character - b.character || compareTexts(a.code, b.code);
