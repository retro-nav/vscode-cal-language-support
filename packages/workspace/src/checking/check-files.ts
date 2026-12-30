import type { CheckSettings } from '@cal/core';
import { hasObjectBelow } from '../files/disk.ts';
import type { Index } from '../index/workspace-index.ts';
import { type WorkControl, workOnFiles } from '../jobs/file-work.ts';
import type { Check } from './checker.ts';
import type { FileFindings, Finding } from './findings.ts';

export type { FileFindings, Finding } from './findings.ts';

export interface CheckOptions {
  /** The text of open documents, as it is at the beginning. */
  open?: ReadonlyMap<string, string>;
  /** What the project says; without rules no code rule counts. */
  settings?: CheckSettings;
}
export interface CheckResult {
  /** In the order of the paths, and in each file from top to bottom. */
  files: FileFindings[];
  /** Files and folders that could not be checked, or not all of them, and why. */
  failed: ReadonlyMap<string, string>;
}

/** Everything that the editor would show in the files of the workspace, but for what is only unused or old in objects of others. Every file has to be read before. */
export async function checkFiles(
  index: Index,
  program: string,
  { open = new Map(), settings = {} }: CheckOptions,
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
    order: { settings },
    control,
  });
  for (const path of index.unread()) {
    if (!open.has(path)) {
      failed.set(path, 'it could not be read');
    }
  }
  for (const path of index.others()) {
    const reason = open.has(path) ? undefined : whyNotCal(path);
    if (reason) {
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
  const files = [...byFile]
    .filter(([, findings]) => findings.length)
    .map(([file, findings]) => ({ file, findings: findings.sort(inText) }));
  return { files: files.sort((a, b) => (a.file < b.file ? -1 : 1)), failed };
}

/** Undefined for a file that has nothing to do with C/AL. */
function whyNotCal(path: string): string | undefined {
  try {
    return hasObjectBelow(path) ? 'something stands before its first object, so it does not count as C/AL' : undefined;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return undefined;
    }
    return `it could not be read: ${(error as Error).message}`;
  }
}

const inText = (a: Finding, b: Finding) =>
  a.line - b.line || a.character - b.character || Number(a.code > b.code) - Number(a.code < b.code);
